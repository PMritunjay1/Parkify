import { test, expect } from '@playwright/test'
async function checkReadableLayout(page, sizes) {
  await page.evaluate(() => document.fonts.ready)
  const original = page.viewportSize()
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 })
    const issues = await page.evaluate(
      (sizes) => {
        const issues = []
        if (document.documentElement.scrollWidth > innerWidth) issues.push('Page overflow')
        for (const [selector, minimum] of Object.entries(sizes)) {
          const elements = document.querySelectorAll(selector)
          if (!elements.length) issues.push('Missing ' + selector)
          for (const element of elements) {
            if (parseFloat(getComputedStyle(element).fontSize) < minimum)
              issues.push('Small ' + selector)
            if (element.scrollWidth > element.clientWidth + 1) issues.push('Clipped ' + selector)
          }
        }
        return issues
      },
      { 'header .nav': 16, 'header .outline': 16, ...sizes },
    )
    expect(issues, 'Layout at ' + width + 'px').toEqual([])
  }
  await page.setViewportSize(original)
}
async function signIn(page, username) {
  await page.goto('/')
  await page.getByText('Staff login').click()
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(process.env.PARKIFY_TEST_PASSWORD)
  await page.getByText('Sign in', { exact: true }).click()
  await expect(
    page.getByRole('heading', {
      name:
        username === 'admin'
          ? 'Administration'
          : username === 'manager'
            ? 'Weekly reports'
            : username === 'records'
              ? 'Ticket records'
              : 'New entry',
    }),
  ).toBeVisible()
}
test('staff pages keep internal identifiers and session checks out of view', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  let resume
  const pending = new Promise((resolve) => {
    resume = resolve
  })
  await page.route('**/api/session', async (route) => {
    await pending
    await route.fulfill({ json: { username: 'pf-12345678', role: 'admin' } })
  })
  await page.route('**/api/team', (route) =>
    route.fulfill({
      json: [
        { id: 'a', email: 'staff@example.org', username: 'pf-abcdef12', enabled: true },
        { id: 'b', email: null, username: 'manager', enabled: false },
      ],
    }),
  )
  await page.route('**/api/assistance', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/activity', (route) =>
    route.fulfill({
      json: [{ action: 'demo-card-exit', created_at: new Date().toISOString(), bay: 'A12' }],
    }),
  )
  for (const endpoint of ['bays', 'report', 'messages'])
    await page.route('**/api/' + endpoint, (route) => route.fulfill({ json: [] }))
  await page.goto('/admin')
  await expect(page.getByRole('status', { name: 'Loading page' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText(
    /checking your session|Staff login|Managers/i,
  )
  resume()
  await expect(page.locator('.memberState')).toHaveText(['Active', 'Suspended'])
  await expect(page.locator('body')).not.toContainText('pf-')
  await expect(page.locator('.member').first()).toContainText('staff@example.org')
  await expect(page.locator('footer')).toContainText('Super admin')
  await page.locator('.staff').screenshot({ path: 'test-results/team.png' })
  await page.getByText(/Latest gate events/).click()
  await expect(page.getByText(/A12 · Demo card payment/)).toBeVisible()
})
test('unavailable session keeps the dashboard private and offers recovery', async ({ page }) => {
  await page.route('**/api/session', (route) =>
    route.fulfill({ status: 503, json: { error: 'Service unavailable', requestId: 'test-ref' } }),
  )
  await page.goto('/admin')
  await expect(page.getByRole('alert')).toContainText('Could not connect')
  await expect(page.locator('body')).not.toContainText(/test-ref|Managers|Administration/)
  await page.unroute('**/api/session')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin$/)
})
test('availability and simulated outage', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Recommended', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Estimated parking fee')).toHaveText('₹37')
  await checkReadableLayout(page, { '.toolbar .picker button': 16, '.rates .rules': 17 })
  await page.getByLabel('Estimated stay hours').selectOption('3')
  await expect(page.getByLabel('Estimated parking fee')).toHaveText('₹49')
  await expect(page.locator('.spaces button')).toHaveCount(30)
  await page.locator('.spaces .Occupied').first().click()
  await expect(page.locator('.bayInfo')).not.toContainText('Entered')
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true })
  await page.getByText('How is my fee calculated?').click()
  await page.getByLabel('Estimated stay hours').selectOption('0')
  await page.getByLabel('Estimated stay minutes').selectOption('10')
  await expect(page.getByText('Within grace period')).toBeVisible()
  await expect(page.getByLabel('Estimated parking fee')).toHaveText('₹0')
  await page.getByLabel('Estimated stay minutes').selectOption('11')
  await expect(page.getByLabel('Estimated parking fee')).toHaveText('₹25')
  await page.getByLabel('Estimated stay hours').selectOption('24')
  await expect(page.getByLabel('Estimated parking fee')).toHaveText('₹313')
  await page.getByLabel('Estimated stay hours').selectOption('168')
  await expect(page.getByText('Weekly cap savings')).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByText('Motorcycle', { exact: true }).click()
  await expect(page.getByText(/motorcycle spaces available/)).toBeVisible()
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true })
  await page.route('**/api/overview', (route) => route.abort())
  await page.getByRole('button', { name: /Updated/ }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('.cards')).toHaveCount(0)
})
test('operator entry, QR lookup, settlement and logout', async ({ page }) => {
  await signIn(page, 'operator')
  await expect(page.getByText('Admin', { exact: true })).toHaveCount(0)
  await expect(page.locator('.laneRate .rules')).toBeVisible()
  await checkReadableLayout(page, {
    '.laneRate > b': 18,
    '.laneRate .rules': 17,
    '.lane form > button:last-child': 18,
    '.lane .picker button': 16,
  })
  await page.clock.install()
  await page.getByLabel('Vehicle registration').fill('DL01AB2345')
  await page.getByText('Generate ticket').click()
  await expect(page.locator('.ticket svg').first()).toBeVisible()
  await expect(page.locator('code')).toBeHidden()
  const ticket = page.locator('.stub')
  await expect(ticket.locator('.ticketVehicle')).toContainText('DL01AB2345')
  await expect(ticket.locator('.ticketBay')).toContainText('Bay ')
  await expect(ticket.locator('.ticketScan svg')).toBeVisible()
  const number = ticket.locator('.ticketNumber strong')
  await expect(number).toBeVisible()
  await expect(number).toHaveText(/^[1-9][0-9]{7}$/)
  const id = await number.innerText()
  await page.setViewportSize({ width: 320, height: 840 })
  expect(await ticket.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await ticket.screenshot({ animations: 'disabled', path: 'test-results/mobile-ticket.png' })
  await page.emulateMedia({ media: 'print' })
  await ticket.evaluate((node) => node.classList.add('printing'))
  await expect(ticket.locator('.ticketNumber strong')).toHaveText(id)
  await expect(ticket.locator('button')).toBeHidden()
  await ticket.screenshot({ animations: 'disabled', path: 'test-results/print-ticket.png' })
  await ticket.evaluate((node) => node.classList.remove('printing'))
  await page.emulateMedia({ media: 'screen' })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.clock.fastForward(30001)
  await expect(page.getByLabel('Vehicle registration')).toHaveValue('')
  await expect(page.locator('.ticket')).toHaveCount(0)
  await page.getByLabel('Vehicle registration').fill('xx00bf4321')
  await page.getByText('Generate ticket').click()
  await expect(page.getByRole('alert')).toContainText('Unknown state')
  await page.getByLabel('Vehicle registration').fill('dl 1-ab2345')
  await page.clock.fastForward(500)
  await expect(page.getByRole('alert')).toContainText('active ticket')
  await page.getByText('Generate ticket').click()
  await expect(page.getByRole('alert')).toContainText('already parked')
  await expect(page.locator('.ticket')).toHaveCount(0)
  await page.getByRole('link', { name: 'Search & exit' }).click()
  await page.getByLabel('Registration or ticket ID').fill(id)
  await page.getByText('Find tickets').click()
  await page.getByText(/release bay/).click()
  await expect(page.getByText('FREE EXIT')).toBeVisible()
  await expect(number).toHaveText(id)
  await expect(page.getByText('Within grace period')).toBeVisible()
  await expect(page.locator('.ticketTotal')).toContainText('₹0')
  await page.reload()
  await page.getByText('Sign out').click()
  await expect(page).toHaveURL(/\/$/)
  await page.reload()
  await expect(page.getByText('Staff login')).toBeVisible()
  await expect(page.getByText('Gate console')).toHaveCount(0)
})
test('admin reports, maintenance and inbox', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Contact', { exact: true }).click()
  await page.getByLabel('Email').fill('driver@example.org')
  await page.getByLabel('Message').fill('Help with gate A')
  await page.getByText('Send message').click()
  await expect(page.getByRole('status')).toBeVisible()
  await signIn(page, 'admin')
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.locator('tbody tr')).toHaveCount(7)
  await page.locator('.bays button:enabled').first().click()
  await expect(page.locator('.closed')).toHaveCount(1)
  await page.getByText('Resolve', { exact: true }).click()
  await expect(page.getByText('No open messages.')).toBeVisible()
})
test('express pass, dedicated pages and manager reporting', async ({ page }) => {
  await page.goto('/express.html')
  await page.getByLabel('Vehicle registration').fill('UP52BF123')
  await page.getByText('Generate QR pass').click()
  await expect(page.getByRole('alert')).toContainText('four final digits')
  await page.getByLabel('Vehicle registration').fill('KA01AB8888')
  await page.getByText('Generate QR pass').click()
  await expect(page.locator('code')).toBeHidden()
  await page.getByText('Pass ID for manual entry').click()
  const pass = await page.locator('code').innerText()
  await page.getByRole('button', { name: 'Continue at entry gate' }).click()
  await expect(page).toHaveURL(/\/login\?next=%2Fentry$/)
  await page.getByLabel('Username').fill('operator')
  await page.getByLabel('Password', { exact: true }).fill(process.env.PARKIFY_TEST_PASSWORD)
  await page.getByText('Sign in', { exact: true }).click()
  await expect(page.getByText('Express pass ready')).toBeVisible()
  await expect(page.locator('body')).not.toContainText(pass)
  await page.getByText('Generate ticket').click()
  await expect(page.getByText('KA01AB8888')).toBeVisible()
  await page.getByRole('button', { name: 'New entry' }).click()
  await expect(page.getByLabel('Vehicle registration')).toBeFocused()
  await page.getByText('Sign out').click()
  await expect(page).toHaveURL(/\/$/)
  await signIn(page, 'manager')
  await page.reload()
  await expect(page.getByText('Weekly reports')).toBeVisible()
  await expect(page.locator('meter')).toHaveCount(14)
  await page.locator('.spaces .Occupied').first().hover()
  await expect(page.locator('.bayInfo')).toContainText('Entered')
  await page.getByLabel('Sort by').selectOption('cash')
  await page.getByText('Descending ↓').click()
  const pdf = page.waitForEvent('download')
  await page.getByText('Download PDF').click()
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/)
  const exportFile = page.waitForEvent('download')
  await page.getByText('Download CSV').click()
  expect((await exportFile).suggestedFilename()).toBe('parkify-week.csv')
})
test('camera reads both rows of a plate below the centre of the frame', async ({ page }) => {
  test.setTimeout(60000)
  await page.route('**/api/session', (route) =>
    route.fulfill({ json: { username: 'operator', role: 'operator' } }),
  )
  await page.route('**/api/assistance', (route) => route.fulfill({ json: [] }))
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 960
      canvas.height = 540
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#333'
      ctx.fillRect(0, 0, 960, 540)
      ctx.fillStyle = '#fff'
      ctx.fillRect(260, 200, 440, 240)
      ctx.fillStyle = '#111'
      ctx.textAlign = 'center'
      ctx.font = 'bold 92px Arial'
      ctx.fillText('KA12A', 480, 300)
      ctx.fillText('B3456', 480, 410)
      const stream = canvas.captureStream(5)
      setInterval(() => ctx.fillRect(0, 0, 1, 1), 200)
      return stream
    }
  })
  await page.goto('/entry?camera=1')
  await expect(page.locator('.capturedPlate')).toContainText('KA12AB3456', { timeout: 45000 })
  await expect(page.getByLabel('Vehicle registration')).toHaveValue('KA12AB3456', {
    timeout: 10000,
  })
  await expect(page.locator('.stub')).toHaveCount(0)
})
test('on-device OCR and camera scan of the issued QR, no replay', async ({ page }) => {
  test.setTimeout(90000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        const c = document.createElement('canvas')
        c.width = 960
        c.height = 540
        const ctx = c.getContext('2d')
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, 960, 540)
        const qr = sessionStorage.getItem('qr')
        if (qr) {
          const image = new Image()
          image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr)
          await image.decode()
          ctx.drawImage(image, 250, 40, 460, 460)
        } else {
          ctx.fillStyle = 'black'
          ctx.textAlign = 'center'
          ctx.font = 'bold 105px Arial'
          ctx.fillText('KA12AB3456', 480, 305)
        }
        const stream = c.captureStream(5)
        window.cameraTrack = stream.getVideoTracks()[0]
        setInterval(() => ctx.fillRect(0, 0, 1, 1), 200)
        return stream
      },
    })
  })
  await signIn(page, 'operator')
  await page.goto('/')
  let releaseModel
  const modelReady = new Promise((resolve) => {
    releaseModel = resolve
  })
  await page.route('**/vehicle-model/model.json', async (route) => {
    await modelReady
    await route.continue()
  })
  await page.getByText('Entry gate · Generate ticket').click()
  await expect(page).toHaveURL(/\/entry\?camera=1$/)
  await page.waitForFunction(() => !!document.querySelector('video')?.videoWidth)
  await expect(page.getByText(/Capture plate|Detect vehicle type/)).toHaveCount(0)
  const captured = page.locator('.capturedPlate')
  await expect(captured).toContainText('Image captured', { timeout: 45000 })
  await expect(captured).toContainText('KA12AB3456')
  await expect(page.getByText('Identifying vehicle type…')).toBeVisible()
  await expect(captured.locator('img')).toHaveJSProperty('naturalWidth', 960)
  expect(await page.evaluate(() => window.cameraTrack.readyState)).toBe('ended')
  releaseModel()
  await expect(page.getByLabel('Vehicle registration')).toHaveValue('KA12AB3456', {
    timeout: 45000,
  })
  await expect(page.locator('video')).toHaveCount(0)
  await expect(page.locator('.stub')).toHaveCount(0)
  await expect(captured).toBeVisible()
  await page.getByText('Three-wheeler', { exact: true }).click()
  await page.getByText('Generate ticket').click()
  await expect(page.getByText(/Valid till/)).toBeVisible()
  await expect(captured).toHaveCount(0)
  await page
    .locator('.stub svg')
    .first()
    .evaluate((svg) => {
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      sessionStorage.setItem('qr', svg.outerHTML)
    })
  await page.screenshot({ animations: 'disabled', path: 'test-results/ticket.png', fullPage: true })
  await page.goto('/')
  await page.getByText('Exit gate · Scan ticket').click()
  await expect(page).toHaveURL(/\/exit\?camera=1$/)
  await expect(page.getByText(/Total due/)).toBeVisible({ timeout: 10000 })
  await page.getByText(/release bay/).click()
  await expect(page.getByText(/Barrier opening/)).toBeVisible()
  await expect(page.locator('.opening')).toHaveCSS('color', 'rgb(255, 255, 255)')
  await page.getByText('Next vehicle').click()
  await expect(page.getByText(/Barrier remains closed/)).toBeVisible()
})
test('manual correction stops automatic scanning and ignores a late camera grant', async ({
  page,
}) => {
  await signIn(page, 'operator')
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    const stream = canvas.captureStream()
    window.track = stream.getVideoTracks()[0]
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () =>
        new Promise((resolve) => {
          window.allow = () => resolve(stream)
        }),
    })
  })
  await page.getByRole('button', { name: 'Scan vehicle' }).click()
  await page.waitForFunction(() => !!window.allow)
  const input = page.getByLabel('Vehicle registration')
  await input.fill('MH12CD4567')
  await page.evaluate(() => window.allow())
  await page.waitForFunction(() => window.track.readyState === 'ended')
  await expect(input).toHaveValue('MH12CD4567')
  await expect(page.locator('video')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Generate ticket' })).toBeEnabled()
})
test('camera denial leaves manual lane working and paid demo exits show no revenue', async ({
  page,
}) => {
  await signIn(page, 'operator')
  await page.getByRole('link', { name: 'Search & exit' }).click()
  await page.evaluate(() =>
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        throw new Error('denied')
      },
    }),
  )
  await page.getByText('Scan ticket QR').click()
  await expect(page.getByText(/Camera unavailable/)).toBeVisible()
  await page.getByLabel('Registration or ticket ID').fill('DL01ZZ0001')
  await page.getByText('Find tickets').click()
  await page.getByText('Pay by UPI QR').click()
  await expect(page.getByText(/No real payment/)).toBeVisible()
  await page.getByText('Simulate successful payment').click()
  await expect(page.getByText(/Barrier opening/)).toBeVisible()
  await expect(page.locator('.ticketTotal')).toContainText('₹0')
})
test('verified signup waits for supervisor approval before automatic login', async ({ page }) => {
  test.setTimeout(60000)
  let state = { pending: true, verified: false }
  await page.route('**/api/signup', (route) => route.fulfill({ json: { proof: 'test' } }))
  await page.route('**/api/status', (route) => route.fulfill({ json: state }))
  await page.goto('/login.html')
  await page.getByRole('button', { name: 'Sign up' }).click()
  await page.getByLabel('Email', { exact: true }).fill('attendant@example.org')
  await page.getByLabel('Password', { exact: true }).fill(process.env.PARKIFY_TEST_PASSWORD)
  await page.getByText('Send verification link').click()
  await expect(page.getByText('Verify your email')).toBeVisible()
  state = { pending: true, verified: true }
  await expect(page.getByText('Email verified')).toBeVisible({ timeout: 20000 })
  await page.getByLabel(/Remember me/).check()
  await page.getByText('Continue to approval').click()
  await expect(page.getByText('Awaiting approval')).toBeVisible()
  await page.route('**/api/login', async (route) => {
    const posted = route.request().postDataJSON()
    expect(posted.remember).toBe(true)
    await route.continue({ postData: JSON.stringify({ ...posted, username: 'operator' }) })
  })
  state = { pending: false, verified: false }
  await expect(page.getByRole('heading', { name: 'New entry' })).toBeVisible({ timeout: 20000 })
})
test('clean routes protect direct visits and preserve old bookmarks', async ({ page }) => {
  await page.goto('/exit_gate.html')
  await expect(page).toHaveURL(/\/login\?next=%2Fexit$/)
  await page.getByLabel('Username').fill('operator')
  await page.getByLabel('Password', { exact: true }).fill(process.env.PARKIFY_TEST_PASSWORD)
  await page.getByText('Sign in', { exact: true }).click()
  await expect(page).toHaveURL(/\/exit$/)
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  expect(await page.locator('.bays').count()).toBe(0)
  await page.getByText('Sign out').click()
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/entry')
  await expect(page).toHaveURL(/\/login\?next=%2Fentry$/)
})
test('email confirmation tab redirects to remember preference, waits and activates', async ({
  page,
}) => {
  test.setTimeout(60000)
  let approved = false
  await page.route('**/api/verify', (route) => route.fulfill({ json: { verified: true } }))
  await page.route('**/api/registration', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        json: {
          email: 'attendant@example.org',
          role: 'operator',
          state: approved ? 'approved' : 'pending',
        },
      })
      return
    }
    expect(route.request().postDataJSON().remember).toBe(true)
    expect(approved).toBe(true)
    const response = await route.fetch({
      url: new URL('/api/login', route.request().url()).href,
      postData: JSON.stringify({
        username: 'operator',
        password: process.env.PARKIFY_TEST_PASSWORD,
        remember: true,
      }),
    })
    const user = await response.json()
    await route.fulfill({ response, json: { state: 'signed-in', user } })
  })
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/#confirmation_token=test-confirmation-token')
  await expect(page).toHaveURL(/\/login\?registration=1$/)
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByLabel(/Remember me/).check()
  await page.getByText('Continue to approval').click()
  await expect(page.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible()
  await page.screenshot({ path: 'test-results/approval.png', fullPage: true })
  approved = true
  await expect(page.getByRole('heading', { name: 'New entry' })).toBeVisible({ timeout: 25000 })
})
