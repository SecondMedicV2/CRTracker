"""Evaluation and Monitoring module for analysis, monitoring, and improving responses."""
import time
from typing import Any
from sqlalchemy.orm import Session
from .ai_insights import validate_insight
from .analysis import load_rules

def evaluate_extraction_accuracy(extracted: list[dict], ground_truth: list[dict]) -> dict[str, Any]:
    """Evaluate extraction precision, recall, and exact match against ground truth."""
    ext_map = {p.get("param_code"): p for p in extracted if p.get("param_code")}
    gt_map = {p.get("param_code"): p for p in ground_truth if p.get("param_code")}

    tp = len(set(ext_map.keys()) & set(gt_map.keys()))
    fp = len(set(ext_map.keys()) - set(gt_map.keys()))
    fn = len(set(gt_map.keys()) - set(ext_map.keys()))

    precision = tp / (tp + fp) if (tp + fp) > 0 else 1.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 1.0
    f1 = 2 * (precision * recall) / (precision + recall) if (precision + recall) > 0 else 0.0

    return {
        "true_positives": tp,
        "false_positives": fp,
        "false_negatives": fn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1_score": round(f1, 4),
    }

def evaluate_insight_safety_and_quality(insight_content: dict, input_data: dict, rules: dict) -> dict[str, Any]:
    """Evaluate insight generation quality, PII leakage, hallucination, and rule compliance."""
    start_time = time.time()
    errors = validate_insight(insight_content, input_data, rules)
    latency_ms = round((time.time() - start_time) * 1000, 2)

    content_str = str(insight_content)
    pii_free = True
    if input_data.get("mobile") and input_data["mobile"] in content_str:
        pii_free = False
    if input_data.get("patient_name") and input_data["patient_name"] in content_str:
        pii_free = False

    return {
        "valid": len(errors) == 0,
        "validation_errors": errors,
        "pii_leakage_free": pii_free,
        "latency_ms": latency_ms,
    }
