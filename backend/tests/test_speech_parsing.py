"""Transcript -> hazard category suggestions (Hindi, Hinglish, English)."""

import pytest

from app.services.speech_service import classify


@pytest.mark.parametrize(
    ("text", "category"),
    [
        ("आगे सड़क पर बड़ा गड्ढा है।", "pothole"),
        ("bhai aage bada gaddha hai", "pothole"),
        ("यहाँ सड़क पर पानी भरा है", "waterlogging"),
        ("सड़क पर बर्फ जमी है", "snow"),
        ("बहुत घना कोहरा है कुछ दिखाई नहीं दे रहा", "fog"),
        ("पेड़ गिरा हुआ है सड़क पर", "fallen_object"),
        ("सड़क पर गाय बैठी है", "animal"),
        ("cattle herd on the highway", "animal"),
        ("आगे रास्ता बंद है", "closure"),
        ("road par barricade laga hai", "obstruction"),
    ],
)
def test_categories(text, category):
    result = classify(text)
    assert result.category == category
    assert result.confidence >= 0.6


def test_unknown_is_other_with_low_confidence():
    r = classify("कुछ अजीब सा है")
    assert r.category == "other" and r.confidence < 0.5 and r.matched == []


def test_ambiguous_lowers_confidence_and_lists_alternatives():
    r = classify("गड्ढे में पानी भरा है")
    assert r.confidence == 0.6
    assert {r.category, *[c for c, _ in r.alternatives]} == {"pothole", "waterlogging"}


def test_english_words_match_whole_words_only():
    assert classify("a nice day").category == "other"  # "ice" inside "nice" must not match
