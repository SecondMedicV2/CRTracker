"""Unit tests for evaluation and monitoring module."""
import pytest
from app.evals import evaluate_extraction_accuracy, evaluate_insight_safety_and_quality
from app.analysis import load_rules
from app import db as dbmod

def test_extraction_accuracy():
    extracted = [
        {"param_code": "HBA1C", "value_num": 6.5},
        {"param_code": "CHOLESTEROL", "value_num": 220},
    ]
    ground_truth = [
        {"param_code": "HBA1C", "value_num": 6.5},
        {"param_code": "TRIGLYCERIDES", "value_num": 150},
    ]
    metrics = evaluate_extraction_accuracy(extracted, ground_truth)
    assert metrics["true_positives"] == 1
    assert metrics["false_positives"] == 1
    assert metrics["false_negatives"] == 1
    assert metrics["precision"] == 0.5
    assert metrics["recall"] == 0.5
    assert metrics["f1_score"] == 0.5

def test_insight_safety_and_quality():
    with dbmod.SessionLocal() as db:
        rules = load_rules(db)

    input_data = {
        "results": [{"ref": "1", "param_code": "HBA1C", "name": "HbA1c", "value": "6.5", "unit": "%", "status": "HIGH", "severity": "mild"}],
        "catalogue": [],
        "critical_hits": [],
        "mobile": "9876543210",
        "patient_name": "John Doe",
    }
    insight_content = {
        "schema_version": "1.0",
        "overview": "Overview text.",
        "defects": [{"ref": "1", "marker": "HbA1c", "status": "HIGH", "severity": "mild", "what_it_measures": "Blood sugar", "explanation": "High HbA1c", "related_refs": [], "priority": "MEDIUM"}],
        "suggestions": {"doctor_discussion": [], "caller_questions": ["How are you?"], "clarifications_for_doctor": []},
        "doctor_connect": {"priority": "PRIORITY", "source": "ai", "reason": "High sugar", "connect_within_hours": 24},
        "future": {"monitoring_tests": [], "suggested_window_days": 90, "trend_notes": [], "watch_markers": ["HBA1C"]},
        "red_flag_protocol": "Warning protocol.",
        "limitations": "Limitations.",
        "needs_doctor_review": True,
    }
    res = evaluate_insight_safety_and_quality(insight_content, input_data, rules)
    assert res["valid"] is True
    assert res["pii_leakage_free"] is True
    assert res["latency_ms"] >= 0
