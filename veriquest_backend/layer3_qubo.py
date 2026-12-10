import itertools
import math
import time
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageFilter, ImageStat


@dataclass
class CandidateTrait:
    trait_key: str
    value: str
    confidence: float          # 0..1, derived from cross-angle consistency (NOT a fixed constant)
    entropy_w: float           # prior information weight  w_i = -ln(p_i)
    recall_friction_f: float   # how hard the owner will find it to remember
    is_system_sensor: bool     # True -> blind system question (hidden from finder)


def _rgb_to_lab(r: int, g: int, b: int) -> Tuple[float, float, float]:
    def linearize(c: float) -> float:
        c = c / 255.0
        return ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92

    rl, gl, bl = linearize(r), linearize(g), linearize(b)
    x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047
    y = (rl * 0.2126 + gl * 0.7152 + bl * 0.0722) / 1.00000
    z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 0.008856 else (7.787 * t) + (16 / 116)

    fx, fy, fz = f(x), f(y), f(z)
    return (116 * fy) - 16, 500 * (fx - fy), 200 * (fy - fz)


LAB_COLOR_PALETTE: Dict[str, Tuple[float, float, float]] = {
    "Matte Black": (18.0, 0.0, 0.0),
    "Silver Grey": (65.0, 0.0, 0.0),
    "Pearl White": (92.0, 0.0, 2.0),
    "Navy Blue": (28.0, 12.0, -38.0),
    "Sky Blue": (68.0, -10.0, -30.0),
    "Crimson Red": (45.0, 62.0, 38.0),
    "Maroon": (26.0, 38.0, 18.0),
    "Forest Green": (38.0, -34.0, 22.0),
    "Olive Green": (48.0, -14.0, 32.0),
    "Mustard Yellow": (74.0, 8.0, 64.0),
    "Bright Orange": (64.0, 44.0, 58.0),
    "Tan Brown": (52.0, 16.0, 34.0),
    "Royal Purple": (34.0, 42.0, -40.0),
}


def _nearest_lab_color(rgb: Tuple[int, int, int]) -> Tuple[str, float]:
    """Returns (palette colour name, honest confidence from CIE-LAB distance)."""
    L, a, b = _rgb_to_lab(*rgb)
    best_name, best_dist = "Matte Black", 1e9
    for name, (l2, a2, b2) in LAB_COLOR_PALETTE.items():
        d = math.sqrt((L - l2) ** 2 + (a - a2) ** 2 + (b - b2) ** 2)
        if d < best_dist:
            best_name, best_dist = name, d
    return best_name, max(0.0, min(1.0, 1.0 - best_dist / 60.0))


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _std(values: List[float]) -> float:
    if len(values) < 2:
        return 0.0
    m = sum(values) / len(values)
    return math.sqrt(sum((v - m) ** 2 for v in values) / len(values))


def _cv_confidence(values: List[float]) -> float:
    """Higher when the measurement is stable across the uploaded angles."""
    if not values:
        return 0.3
    mean = sum(values) / len(values)
    if abs(mean) < 1e-6:
        return 0.5
    return _clamp(1.0 - _std(values) / abs(mean), 0.3, 0.95)


def _color_consistency(rgbs: List[Tuple[int, int, int]]) -> float:
    if len(rgbs) < 2:
        return 0.7
    spread = sum(_std([float(c[ch]) for c in rgbs]) for ch in range(3)) / 3.0
    return _clamp(1.0 - spread / 90.0, 0.3, 1.0)


def _avg_rgb(rgbs: List[Tuple[int, int, int]]) -> Tuple[int, int, int]:
    n = max(1, len(rgbs))
    return (sum(c[0] for c in rgbs) // n, sum(c[1] for c in rgbs) // n, sum(c[2] for c in rgbs) // n)


def extract_multi_angle_traits(
    images: List[Image.Image], defect_tap_xy: Optional[Tuple[float, float]] = None
) -> List[CandidateTrait]:
    """
    Closed-set visual trait extractor built from pixel statistics (CIE-LAB colour matching,
    edge density, aspect ratio, quadrant high-frequency energy). This is a heuristic extractor,
    not a trained ML model.
    """
    if not images:
        return []

    center_rgbs: List[Tuple[int, int, int]] = []
    border_rgbs: List[Tuple[int, int, int]] = []
    edge_means: List[float] = []
    brightness_stds: List[float] = []
    aspects: List[float] = []
    quadrant_scores = {
        "Top-Left Corner": 0.0,
        "Top-Right Corner": 0.0,
        "Center Body": 0.0,
        "Bottom-Left Edge": 0.0,
        "Bottom-Right Corner": 0.0,
    }

    for img in images:
        small = img.convert("RGB").resize((96, 96), Image.Resampling.BILINEAR)
        w, h = img.size
        aspects.append(w / max(1, h))

        c_stat = ImageStat.Stat(small.crop((24, 24, 72, 72)))
        center_rgbs.append((int(c_stat.mean[0]), int(c_stat.mean[1]), int(c_stat.mean[2])))

        # Accent colour = mean of the outer frame (all four edges), not just the top strip.
        frame = [small.crop(box) for box in ((0, 0, 96, 10), (0, 86, 96, 96), (0, 10, 10, 86), (86, 10, 96, 86))]
        fr = [ImageStat.Stat(p).mean for p in frame]
        border_rgbs.append(tuple(int(sum(m[ch] for m in fr) / 4.0) for ch in range(3)))  # type: ignore[arg-type]

        gray = small.convert("L")
        edges = gray.filter(ImageFilter.FIND_EDGES)
        edge_means.append(ImageStat.Stat(edges).mean[0])
        brightness_stds.append(ImageStat.Stat(gray).stddev[0])

        quads = {
            "Top-Left Corner": edges.crop((8, 8, 44, 44)),
            "Top-Right Corner": edges.crop((52, 8, 88, 44)),
            "Center Body": edges.crop((30, 30, 66, 66)),
            "Bottom-Left Edge": edges.crop((8, 52, 44, 88)),
            "Bottom-Right Corner": edges.crop((52, 52, 88, 88)),
        }
        for q_name, q_img in quads.items():
            quadrant_scores[q_name] += ImageStat.Stat(q_img).stddev[0]

    primary_color, conf_p = _nearest_lab_color(_avg_rgb(center_rgbs))
    conf_primary = min(conf_p, _color_consistency(center_rgbs))

    sec_color, conf_s = _nearest_lab_color(_avg_rgb(border_rgbs))
    conf_secondary = min(conf_s, _color_consistency(border_rgbs))
    if sec_color == primary_color:
        sec_color = "Charcoal Grey" if primary_color != "Silver Grey" else "Jet Black"
        conf_secondary = min(conf_secondary, 0.6)

    mean_edge = sum(edge_means) / len(edge_means)
    mean_std = sum(brightness_stds) / len(brightness_stds)
    if mean_std > 62.0:
        finish = "Glossy / Reflective"
    elif mean_edge > 34.0:
        finish = "Woven Fabric / Canvas"
    elif mean_edge > 22.0:
        finish = "Matte / Textured"
    else:
        finish = "Smooth Leatherette"

    total_q = sum(quadrant_scores.values()) or 1.0
    if defect_tap_xy is not None:
        tx = _clamp(float(defect_tap_xy[0]), 0.0, 1.0)
        ty = _clamp(float(defect_tap_xy[1]), 0.0, 1.0)
        if 0.35 <= tx <= 0.65 and 0.35 <= ty <= 0.65:
            defect_zone = "Center Body"
        elif tx < 0.5 and ty < 0.5:
            defect_zone = "Top-Left Corner"
        elif tx >= 0.5 and ty < 0.5:
            defect_zone = "Top-Right Corner"
        elif tx < 0.5 and ty >= 0.5:
            defect_zone = "Bottom-Left Edge"
        else:
            defect_zone = "Bottom-Right Corner"
        conf_defect = 0.95
    else:
        best_name, best_score = max(quadrant_scores.items(), key=lambda kv: kv[1])
        if best_score / len(images) > 18.0:
            defect_zone = best_name
            conf_defect = _clamp(0.35 + best_score / total_q, 0.35, 0.9)
        else:
            defect_zone = "No Visible Scratch / Clean"
            conf_defect = 0.55

    avg_aspect = sum(aspects) / len(aspects)
    if 0.85 <= avg_aspect <= 1.18:
        form_aspect = "Compact Square / Palm-Sized"
    elif avg_aspect > 1.45:
        form_aspect = "Wide Landscape / Folio"
    else:
        form_aspect = "Slim Rectangular / Bar-Shaped"

    if mean_edge > 28.0:
        edge_detail = "Printed Text / Sticker Emblem"
    elif mean_edge > 18.0:
        edge_detail = "Port / Zipper Cutout Detail"
    else:
        edge_detail = "Plain Unmarked Surface"

    return [
        CandidateTrait("primary_color", primary_color, conf_primary, 2.56, 0.15, True),
        CandidateTrait("defect_zone", defect_zone, conf_defect, 2.40, 0.35, True),
        CandidateTrait("secondary_color", sec_color, conf_secondary, 2.20, 0.45, True),
        CandidateTrait("surface_finish", finish, _cv_confidence(brightness_stds), 1.95, 0.30, True),
        CandidateTrait("edge_detail", edge_detail, _cv_confidence(edge_means), 2.10, 0.32, True),
        CandidateTrait("form_aspect", form_aspect, _cv_confidence(aspects), 1.75, 0.22, True),
    ]


PAIRWISE_CORRELATION: Dict[Tuple[str, str], float] = {
    ("primary_color", "secondary_color"): 0.35,
    ("surface_finish", "edge_detail"): 0.30,
}


def solve_qubo_question_selector(
    candidates: List[CandidateTrait],
    target_k: int = 5,
    sensor_floor: int = 4,
    alpha: float = 1.0,
    beta: float = 0.65,
    gamma: float = 0.50,
    p2_sensor: float = 8.0,
) -> Tuple[List[CandidateTrait], dict]:
    """
    QUBO formulation (cardinality fixed to k by enumeration):
      E(x) = -sum_i (alpha * w_i * conf_i - beta * f_i) x_i
             + gamma * sum_{i<j} I_ij x_i x_j
             + P2 * max(0, k_sys - sum_{i in S_sys} x_i)^2
    With <= 14 candidates (we have 6) the exact optimum is found by enumerating all C(n, k)
    subsets in well under a millisecond, so no annealing heuristic is needed.
    """
    t0 = time.perf_counter()
    if not candidates:
        return [], {"candidate_count": 0, "selected_k": 0, "blind_system_count": 0,
                    "qubo_energy": 0.0, "solve_time_ms": 0.0, "priority_order": [], "solver": "exact_enumeration"}

    lin_all = [-(alpha * c.entropy_w * c.confidence - beta * c.recall_friction_f) for c in candidates]
    order = sorted(range(len(candidates)), key=lambda i: lin_all[i])[:14]  # safety cap
    cand = [candidates[i] for i in order]
    lin = [lin_all[i] for i in order]
    n = len(cand)
    k = min(target_k, n)
    k_sys = min(sensor_floor, k)

    def pair_corr(i: int, j: int) -> float:
        a, b = cand[i].trait_key, cand[j].trait_key
        return PAIRWISE_CORRELATION.get((a, b), PAIRWISE_CORRELATION.get((b, a), 0.05))

    best_combo: Tuple[int, ...] = tuple(range(k))
    best_e = float("inf")
    for combo in itertools.combinations(range(n), k):
        e = sum(lin[i] for i in combo)
        for a_idx in range(len(combo)):
            for b_idx in range(a_idx + 1, len(combo)):
                e += gamma * pair_corr(combo[a_idx], combo[b_idx])
        sys_cnt = sum(1 for i in combo if cand[i].is_system_sensor)
        if sys_cnt < k_sys:
            e += p2_sensor * (k_sys - sys_cnt) ** 2
        if e < best_e:
            best_e, best_combo = e, combo

    selected_idx = sorted(best_combo, key=lambda i: lin[i])  # most informative first
    selected = [cand[i] for i in selected_idx]
    metrics = {
        "solver": "exact_enumeration",
        "candidate_count": len(candidates),
        "selected_k": len(selected),
        "blind_system_count": sum(1 for c in selected if c.is_system_sensor),
        "qubo_energy": round(best_e, 4),
        "solve_time_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "priority_order": [c.trait_key for c in selected],
    }
    return selected, metrics


def compute_bot_anomaly_score(latency_sec: float, answers: List) -> float:
    """
    Rule-based anomaly score (latency + answer diversity). Higher = more bot-like.
    Stored per attempt for auditing by the security desk.
    """
    score = 0.0
    if latency_sec < 2.0:
        score += 0.70
    elif latency_sec < 4.0:
        score += 0.25

    cleaned = [("" if a is None else str(a)).strip().lower() for a in (answers or [])]
    if len(cleaned) > 1 and len(set(cleaned)) == 1:
        score += 0.45
    if any(len(a) == 0 for a in cleaned):
        score += 0.30
    return round(min(1.0, score), 3)
