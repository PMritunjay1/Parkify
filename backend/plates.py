"""Supported registration formats. Existing records remain searchable at exit."""

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .core import require

rules = json.loads(
    (Path(__file__).resolve().parents[1] / "db" / "plates.json").read_text()
)
prefixes = set(
    " ".join(rules[key] for key in ("states", "territories", "legacy")).split()
)
ist = timezone(timedelta(hours=5, minutes=30))


def plate(value):
    require(
        len(value) <= 24 and re.fullmatch("[a-zA-Z0-9 -]+", value),
        400,
        rules["characters"],
    )
    value = value.replace(" ", "").replace("-", "").upper()
    if value[:2].isdigit():
        match = re.fullmatch(rules["bharat"], value)
        require(match, 400, rules["invalid"])
        year, number, series = match.groups()
        require(21 <= int(year) <= datetime.now(ist).year % 100, 400, rules["year"])
        require(int(number), 400, rules["number"])
        return value
    require(value[:2] in prefixes, 400, rules["unknown"])
    match = re.fullmatch(rules["standard"], value)
    require(match, 400, rules["invalid"])
    prefix, office, series, number = match.groups()
    require(int(office), 400, rules["district"])
    require(int(number), 400, rules["number"])
    return prefix + office.zfill(2) + series + number


def aliases(number):
    # Records issued before normalization may use DL1 instead of DL01.
    if number[:2].isalpha() and number[2] == "0":
        return [number, number[:2] + number[3:]]
    return [number]


def lookup_numbers(value):
    number = re.sub("[ -]", "", value.upper())
    standard = re.fullmatch(rules["standard"], number)
    require(
        standard or re.fullmatch("[0-9]{2}BH[0-9]{4}[A-Z]{1,2}", number),
        400,
        rules["invalid"],
    )
    if standard:
        prefix, office, series, serial = standard.groups()
        return aliases(prefix + office.zfill(2) + series + serial)
    return [number]
