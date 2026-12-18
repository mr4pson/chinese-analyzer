"""Base interfaces for RU/CN collectors and Chinese/Russian auto parts text parser."""

from __future__ import annotations

import re
from abc import ABC, abstractmethod
from dataclasses import dataclass

from chinese_analyzer.models import CnQuote, Condition, Part, RuSnapshot

# Common Chinese auto OEM patterns (Geely, Chery, Haval, Lixiang, Zeekr, Changan, BYD)
_OEM_PATTERNS = [
    re.compile(r"\b\d{10}\b"),  # 10-digit numeric (Geely, Zeekr, BYD)
    re.compile(r"\b[A-Z]\d{2}-\d{7}[A-Z]{0,2}\b"),  # Chery e.g. T15-3703010
    re.compile(r"\b\d{9}[A-Z]{1,3}\b"),  # Chery/Exeed e.g. 602001319AA
    re.compile(r"\b[A-Z]{1,3}\d{2,4}-[A-Z0-9]{5,10}\b"),  # Lixiang/Haval/Tank
    re.compile(r"\b\d{7}[A-Z]{2}\d{2}[A-Z]?\b"),  # Haval/GWM e.g. 4121100XKN01A
]

# Keywords indicating incomplete accessory traps on 1688/Taobao/Avito
_TRAP_KEYWORDS_CN = (
    "灯罩",  # headlight lens only
    "后壳",  # back housing only
    "支架",  # bracket only
    "卡扣",  # clip only
    "盖板",  # cover only
    "贴膜",  # film/sticker
    "定金",  # deposit/prepayment fake price
    "补差价",  # price difference filler
    "邮费",  # shipping filler
)

_TRAP_KEYWORDS_RU = (
    "стекло фары",
    "корпус фары",
    "ремкомплект",
    "крепление",
    "заглушка",
    "крышка",
    "под заказ предоплата",
)


@dataclass(slots=True)
class ParsedListingSignals:
    extracted_oems: list[str]
    detected_condition: Condition
    is_complete_assembly: bool
    trap_reason: str | None


class OemTextParser:
    """
    Lightweight rule-based classifier for messy Avito/1688/Taobao titles.
    Can be paired with an LLM classifier in Stage 3 for edge cases.
    """

    @staticmethod
    def extract_oems(text: str) -> list[str]:
        upper = text.upper()
        found: list[str] = []
        for pattern in _OEM_PATTERNS:
            for match in pattern.findall(upper):
                if match not in found:
                    found.append(match)
        return found

    @staticmethod
    def detect_condition(text: str) -> Condition:
        low = text.lower()
        # Used / dismantled markers
        if any(
            kw in low
            for kw in ("拆车", "二手", "原车拆", "б/у", "б.у", "разбор", "контракт")
        ):
            return "used"
        # Aftermarket / replica markers
        if any(
            kw in low
            for kw in ("副厂", "高仿", "品牌件", "替代", "аналог", "дубликат", "не оригинал")
        ):
            return "aftermarket"
        # Default / OEM new markers ("原厂全新", "纯正", "оригинал")
        return "oem_new"

    @staticmethod
    def check_complete_assembly(text: str) -> tuple[bool, str | None]:
        low = text.lower()
        for kw in _TRAP_KEYWORDS_CN:
            if kw in text:
                return False, f"CN trap keyword detected: {kw}"
        for kw in _TRAP_KEYWORDS_RU:
            if kw in low:
                return False, f"RU trap keyword detected: {kw}"
        return True, None

    @classmethod
    def parse(cls, title: str, description: str = "") -> ParsedListingSignals:
        combined = f"{title} {description}".strip()
        oems = cls.extract_oems(combined)
        condition = cls.detect_condition(combined)
        is_complete, trap_reason = cls.check_complete_assembly(combined)
        return ParsedListingSignals(
            extracted_oems=oems,
            detected_condition=condition,
            is_complete_assembly=is_complete,
            trap_reason=trap_reason,
        )


class BaseRuCollector(ABC):
    """Interface for future live RU collectors (Avito Pro, ZZAP, etc.)."""

    source_name: str = "generic_ru"

    @abstractmethod
    def fetch_snapshot(self, part: Part) -> list[RuSnapshot]:
        raise NotImplementedError


class BaseCnCollector(ABC):
    """Interface for future live CN collectors (1688/Taobao API gateways, Xianyu)."""

    source_name: str = "generic_cn"

    @abstractmethod
    def fetch_quotes(self, part: Part) -> list[CnQuote]:
        raise NotImplementedError
