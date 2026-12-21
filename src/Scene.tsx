// Oblique projection keeps the cars, road markings and curbs on the same plane.
type Point = [number, number, number]
function xy([x, y, z]: Point) {
  return [248 + (x - y) * 0.92, 31 + (x + y) * 0.44 - z]
}
function face(points: Point[], fill: string) {
  return <polygon points={points.map((p) => xy(p).join(',')).join(' ')} fill={fill} />
}
function block(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  top: string,
  front: string,
  side: string,
) {
  return (
    <g>
      {face(
        [
          [x, y + d, z],
          [x + w, y + d, z],
          [x + w, y + d, z + h],
          [x, y + d, z + h],
        ],
        front,
      )}
      {face(
        [
          [x + w, y, z],
          [x + w, y + d, z],
          [x + w, y + d, z + h],
          [x + w, y, z + h],
        ],
        side,
      )}
      {face(
        [
          [x, y, z + h],
          [x + w, y, z + h],
          [x + w, y + d, z + h],
          [x, y + d, z + h],
        ],
        top,
      )}
    </g>
  )
}
function Car({ x, y, color }: { x: number; y: number; color: string }) {
  const [a, b] = xy([x, y, 0])
  return (
    <g transform={`translate(${a},${b - 31})`}>
      <g transform="translate(-248 0)">
        {block(-3, -2, 0, 80, 42, 1, '#142f32', '#132c30', '#132c30')}
      </g>
      {[14, 62].map((p) => {
        const [cx, cy] = xy([p, 38, 7])
        return (
          <g key={p}>
            <ellipse cx={cx - 248} cy={cy} rx="6" ry="8" fill="#0c242a" />
            <ellipse cx={cx - 248} cy={cy} rx="3" ry="4" fill="#91aca8" />
          </g>
        )
      })}
      <g transform="translate(-248 0)">
        {block(0, 0, 10, 76, 38, 13, color, color, color)}
        {face(
          [
            [0, 38, 10],
            [76, 38, 10],
            [76, 38, 23],
            [0, 38, 23],
          ],
          '#06253244',
        )}
        {face(
          [
            [76, 38, 10],
            [76, 0, 10],
            [76, 0, 23],
            [76, 38, 23],
          ],
          '#051b2870',
        )}
        {face(
          [
            [8, 36, 23],
            [58, 36, 23],
            [46, 32, 36],
            [18, 32, 36],
          ],
          '#153c48',
        )}
        {face(
          [
            [46, 32, 36],
            [58, 36, 23],
            [58, 2, 23],
            [46, 6, 36],
          ],
          '#20505d',
        )}
        {face(
          [
            [18, 6, 36],
            [46, 6, 36],
            [46, 32, 36],
            [18, 32, 36],
          ],
          color,
        )}
        {face(
          [
            [31, 36, 23],
            [34, 36, 23],
            [33, 32, 36],
            [30, 32, 36],
          ],
          color,
        )}
        {block(76, 3, 17, 1, 9, 4, '#fff', '#fff', '#fffadd')}
        {block(76, 26, 17, 1, 9, 4, '#fff', '#fff', '#fffadd')}
        {block(76, 13, 12, 1, 12, 4, '#183939', '#183939', '#183939')}
      </g>
    </g>
  )
}
export function Scene() {
  return (
    <svg className="scene" aria-hidden="true" viewBox="0 0 548 304">
      <defs>
        <pattern id="grid" width="100" height="48" patternUnits="userSpaceOnUse">
          <path d="M0 0L100 48M0 48L100 0" stroke="#99f6d7" opacity=".1" fill="none" />
        </pattern>
      </defs>
      <rect width="548" height="304" fill="url(#grid)" />
      {block(0, 0, -14, 290, 235, 14, '#426964', '#1d514d', '#173f3f')}
      {block(4, 4, 0, 282, 227, 1, '#274d51', '#9fcabe', '#679c8a')}
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          {block(12, 12 + i * 52, 1, 91, 2, 1, '#b0cdc4', '#719991', '#719991')}
          {block(186, 12 + i * 52, 1, 91, 2, 1, '#b0cdc4', '#719991', '#719991')}
          {block(143, 12 + i * 45, 1, 3, 22, 1, '#fffccb', '#fd9', '#fd9')}
        </g>
      ))}
      {block(188, 67, 1, 87, 48, 1, '#8ab55e', '#cfff70', '#cfff70')}
      {block(190, 69, 2, 83, 44, 1, '#517956', '#bcf450', '#bcf450')}
      <Car x={17} y={20} color="#c8d8ff" />
      <Car x={17} y={72} color="#ffad59" />
      <Car x={17} y={176} color="#eef6f4" />
      <Car x={195} y={20} color="#87d4c7" />
      <Car x={195} y={124} color="#e8eef9" />
      <Car x={195} y={176} color="#fc7f61" />
      {[
        [22, 156],
        [53, 183],
        [488, 115],
        [514, 142],
        [120, 237],
      ].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <ellipse rx="16" ry="6" fill="#022e2b" />
          <path d="M0 0V-36" stroke="#7ea891" strokeWidth="5" />
          <ellipse cy="-31" rx="14" ry="24" fill="#247460" />
          <ellipse cx="-4" cy="-37" rx="11" ry="18" fill="#46a678" />
        </g>
      ))}
      <g transform="translate(376 170)">
        <ellipse rx="16" ry="7" fill="#c9f86b" opacity=".55" />
        <path d="M0 0Q-37 -39 -37 -61a37 37 0 1 1 74 0Q37 -39 0 0" fill="#d2fb68" />
        <text y="-46" textAnchor="middle" fontSize="42" fontWeight="900" fill="#08463d">
          P
        </text>
      </g>
    </svg>
  )
}
