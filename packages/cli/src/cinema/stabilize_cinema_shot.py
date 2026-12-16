#!/usr/bin/env python3
"""Stabilizer v4: 6-DOF Affine Lock + Ghost-Free Static Plate Freeze + 5-Frame DIS MC-Temporal De-Boil + Optional ROI Lock."""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

STABILIZER_VERSION = "v4"
STABILIZER_BACKEND = "opencv_v4"

DEBOIL_PRESETS = {
    "off": "",
    "mild": "atadenoise=0a=0.04:0b=0.09:1a=0.04:1b=0.09:2a=0.04:2b=0.09:s=7",
    "medium": "atadenoise=0a=0.06:0b=0.14:1a=0.06:1b=0.14:2a=0.06:2b=0.14:s=11",
}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Stabilizer v4: 6-DOF Affine lock, ghost-free background freeze, and DIS motion-compensated temporal de-boil."
    )
    p.add_argument("--in", dest="in_path", required=True, help="Input MP4 video path")
    p.add_argument("--out", dest="out_path", required=True, help="Output stabilized MP4 path")
    p.add_argument(
        "--camera-mode",
        choices=["auto", "static", "moving"],
        default="auto",
        help="Force static tripod lock, smooth trajectory, or auto-detect (default: auto)",
    )
    p.add_argument(
        "--bg-freeze",
        type=float,
        default=1.0,
        help="Static background freeze strength 0.0-1.0 on strictly static zones (default: 1.0)",
    )
    p.add_argument(
        "--deboil",
        choices=["off", "mild", "medium"],
        default="mild",
        help="Post-encode temporal de-boil preset (default: mild)",
    )
    p.add_argument(
        "--mc-deboil",
        choices=["on", "off"],
        default="on",
        help="5-frame DIS motion-compensated temporal de-boil on moving characters (default: on)",
    )
    p.add_argument(
        "--anchor-source",
        default="",
        help="Optional external MP4 (uses frame 0) or PNG to lock 6-DOF affine coordinates",
    )
    p.add_argument(
        "--shared-bg",
        default="",
        help="Optional shared clean RGB PNG background plate for static zones",
    )
    p.add_argument(
        "--save-bg",
        default="",
        help="Optional output PNG path to save this shot's clean affine-locked background plate",
    )
    p.add_argument(
        "--lock-roi",
        action="append",
        default=[],
        help="Optional deterministic illumination-adapted ROI lock: 'x,y,w,h' (uses --lock-roi-source or frame 0)",
    )
    p.add_argument(
        "--lock-polygon",
        action="append",
        default=[],
        help="Optional deterministic illumination-adapted polygonal architecture lock: 'x1,y1;x2,y2;x3,y3;...' with foreground occlusion protection",
    )
    p.add_argument(
        "--lock-roi-source",
        default="",
        help="Optional MP4 (frame 0) or PNG source image for --lock-roi / --lock-polygon regions (defaults to anchor or frame 0)",
    )
    p.add_argument("--crf", type=int, default=16, help="x264 CRF quality (default: 16)")
    p.add_argument("--audit-json", default="", help="Optional JSON path to save before/after jitter & ghost metrics")
    p.add_argument("--dry-run", action="store_true", help="Validate inputs and print plan JSON")
    return p.parse_args()


def probe_video(path: Path) -> dict:
    raw = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            str(path),
        ],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    data = json.loads(raw)
    vstream = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    if not vstream:
        raise RuntimeError(f"No video stream in {path}")
    astream = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), None)
    return {
        "width": int(vstream["width"]),
        "height": int(vstream["height"]),
        "r_frame_rate": vstream.get("r_frame_rate", "24/1"),
        "has_audio": astream is not None,
    }


def load_reference_rgb(path: Path, W: int, H: int):
    import cv2
    import numpy as np

    suffix = path.suffix.lower()
    if suffix in (".mp4", ".mov", ".mkv", ".webm"):
        raw = subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                str(path),
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-vf",
                f"scale={W}:{H}",
                "-",
            ],
            check=True,
            capture_output=True,
        ).stdout
        return np.frombuffer(raw, dtype=np.uint8).reshape(H, W, 3).copy()
    bgr = cv2.imread(str(path))
    if bgr is None:
        raise RuntimeError(f"Failed to read reference image: {path}")
    if bgr.shape[1] != W or bgr.shape[0] != H:
        bgr = cv2.resize(bgr, (W, H), interpolation=cv2.INTER_AREA)
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def gaussian_smooth_1d(arr, sigma: float = 8.0):
    import numpy as np

    radius = max(1, int(round(3.0 * sigma)))
    x = np.arange(-radius, radius + 1, dtype=np.float64)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= k.sum()
    padded = np.pad(arr.astype(np.float64), radius, mode="edge")
    return np.convolve(padded, k, mode="valid")


def estimate_frame_to_frame_motion(grays_u8, W: int, H: int, mask_u8=None):
    """Estimate frame-to-frame similarity motion (dx, dy, da, dlog_s) via LK sparse tracking + RANSAC."""
    import cv2
    import numpy as np

    N = len(grays_u8)
    dxs = np.zeros(N, dtype=np.float64)
    dys = np.zeros(N, dtype=np.float64)
    das = np.zeros(N, dtype=np.float64)
    dls = np.zeros(N, dtype=np.float64)

    small = [cv2.resize(g, (W // 2, H // 2), interpolation=cv2.INTER_AREA) for g in grays_u8]
    small_mask = cv2.resize(mask_u8, (W // 2, H // 2), interpolation=cv2.INTER_NEAREST) if mask_u8 is not None else None
    lk_params = dict(winSize=(21, 21), maxLevel=3, criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))

    for i in range(1, N):
        pts0 = cv2.goodFeaturesToTrack(
            small[i - 1], maxCorners=260, qualityLevel=0.01, minDistance=20, blockSize=5, mask=small_mask
        )
        if pts0 is None or len(pts0) < 12:
            continue
        pts1, status, _ = cv2.calcOpticalFlowPyrLK(small[i - 1], small[i], pts0, None, **lk_params)
        if pts1 is None or status is None:
            continue
        ok = status.ravel() == 1
        p0, p1 = pts0[ok], pts1[ok]
        if len(p0) < 10:
            continue
        M, inliers = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=2.0)
        if M is None or inliers is None or int(inliers.sum()) < 8:
            continue
        a, b, tx = float(M[0, 0]), float(M[0, 1]), float(M[0, 2]) * 2.0
        c, d, ty = float(M[1, 0]), float(M[1, 1]), float(M[1, 2]) * 2.0
        scale = float(np.hypot(a, c))
        if not (0.94 <= scale <= 1.06) or abs(tx) > 40.0 or abs(ty) > 40.0:
            continue
        angle = float(np.arctan2(c, a))
        cx, cy = W * 0.5, H * 0.5
        tx_c = (a * cx + b * cy + tx) - cx
        ty_c = (c * cx + d * cy + ty) - cy
        dxs[i] = tx_c
        dys[i] = ty_c
        das[i] = angle
        dls[i] = float(np.log(scale))

    return dxs, dys, das, dls


def build_similarity_matrix(dx: float, dy: float, da: float, dlog_s: float, W: int, H: int):
    import numpy as np

    cx, cy = W * 0.5, H * 0.5
    s = float(np.exp(dlog_s))
    ca, sa = float(np.cos(da)), float(np.sin(da))
    a = s * ca
    b = -s * sa
    c = s * sa
    d = s * ca
    tx = cx + dx - (a * cx + b * cy)
    ty = cy + dy - (c * cx + d * cy)
    return np.array([[a, b, tx], [c, d, ty]], dtype=np.float32)


def parse_rois(roi_strings: list[str]) -> list[tuple[int, int, int, int]]:
    rois = []
    for s in roi_strings:
        parts = [int(p.strip()) for p in s.split(",")]
        if len(parts) != 4 or parts[2] <= 0 or parts[3] <= 0:
            raise ValueError(f"Invalid --lock-roi '{s}', expected x,y,w,h with w > 0 and h > 0")
        rois.append((parts[0], parts[1], parts[2], parts[3]))
    return rois


def parse_polygons(poly_strings: list[str]) -> list[list[tuple[int, int]]]:
    polygons: list[list[tuple[int, int]]] = []
    for s in poly_strings:
        pts: list[tuple[int, int]] = []
        for token in s.split(";"):
            token = token.strip()
            if not token:
                continue
            coords = [int(round(float(c.strip()))) for c in token.split(",")]
            if len(coords) != 2:
                raise ValueError(f"Invalid --lock-polygon vertex '{token}', expected x,y")
            pts.append((coords[0], coords[1]))
        if len(pts) < 3:
            raise ValueError(f"Invalid --lock-polygon '{s}', expected at least 3 vertices 'x1,y1;x2,y2;x3,y3'")
        polygons.append(pts)
    return polygons


def main() -> int:
    args = parse_args()
    in_path = Path(args.in_path).resolve()
    out_path = Path(args.out_path).resolve()
    if not in_path.exists():
        print(f"Missing --in file: {in_path}", file=sys.stderr)
        return 1

    rois = parse_rois(args.lock_roi)
    polygons = parse_polygons(args.lock_polygon)
    plan = {
        "version": STABILIZER_VERSION,
        "backend": STABILIZER_BACKEND,
        "in": str(in_path),
        "out": str(out_path),
        "camera_mode_arg": args.camera_mode,
        "bg_freeze": args.bg_freeze,
        "mc_deboil": args.mc_deboil,
        "deboil": args.deboil,
        "deboil_filter": DEBOIL_PRESETS[args.deboil],
        "anchor_source": str(Path(args.anchor_source).resolve()) if args.anchor_source else None,
        "shared_bg": str(Path(args.shared_bg).resolve()) if args.shared_bg else None,
        "lock_rois": rois,
        "lock_polygons": polygons,
        "lock_roi_source": str(Path(args.lock_roi_source).resolve()) if args.lock_roi_source else None,
        "crf": args.crf,
        "audit_json": str(Path(args.audit_json).resolve()) if args.audit_json else None,
    }
    if args.dry_run:
        print(json.dumps(plan, indent=2))
        return 0

    import cv2
    import numpy as np

    t0 = time.time()
    info = probe_video(in_path)
    W, H = info["width"], info["height"]
    fps_str = info["r_frame_rate"]

    raw_bytes = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(in_path), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        check=True,
        capture_output=True,
    ).stdout
    frames = np.frombuffer(raw_bytes, dtype=np.uint8).reshape(-1, H, W, 3)
    N = len(frames)
    if N < 3:
        print(f"Video too short ({N} frames)", file=sys.stderr)
        return 1

    grays_u8 = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY) for f in frames]
    grays = [g.astype(np.float32) for g in grays_u8]

    # === AUTO STATIC-BACKGROUND MASK FOR MOTION CLASSIFICATION ===
    sample_idx = list(range(0, N, max(1, N // 60)))
    blur_hp_samples = []
    for idx in sample_idx:
        g4 = cv2.GaussianBlur(grays[idx], (0, 0), 4.0)
        g20 = cv2.GaussianBlur(grays[idx], (0, 0), 20.0)
        blur_hp_samples.append(g4 - g20)
    hp_std = np.std(np.stack(blur_hp_samples, axis=0), axis=0)

    thresh = float(np.percentile(hp_std, 60))
    static_mask = (hp_std <= thresh).astype(np.uint8) * 255
    static_mask = cv2.erode(static_mask, np.ones((13, 13), np.uint8))
    margin = 16
    static_mask[:margin, :] = 0
    static_mask[-margin:, :] = 0
    static_mask[:, :margin] = 0
    static_mask[:, -margin:] = 0

    mask_coverage = float((static_mask > 0).mean())
    if mask_coverage < 0.15:
        thresh = float(np.percentile(hp_std, 72))
        static_mask = (hp_std <= thresh).astype(np.uint8) * 255
        static_mask = cv2.erode(static_mask, np.ones((7, 7), np.uint8))
        static_mask[:margin, :] = 0
        static_mask[-margin:, :] = 0
        static_mask[:, :margin] = 0
        static_mask[:, -margin:] = 0
        mask_coverage = float((static_mask > 0).mean())

    # === CLASSIFY CAMERA MOTION ===
    dxs, dys, das, dls = estimate_frame_to_frame_motion(grays_u8, W, H, mask_u8=static_mask)
    cum_x = np.cumsum(dxs)
    cum_y = np.cumsum(dys)
    cum_a = np.cumsum(das)
    cum_ls = np.cumsum(dls)
    max_drift = float(max(np.ptp(cum_x), np.ptp(cum_y)))
    max_scale_delta = float(np.ptp(np.exp(cum_ls)))

    if args.camera_mode == "static":
        camera_mode = "static_tripod"
    elif args.camera_mode == "moving":
        camera_mode = "smooth_trajectory"
    else:
        camera_mode = "static_tripod" if (max_scale_delta < 0.015 and max_drift < 12.0) else "smooth_trajectory"

    hp_grays = [g - cv2.GaussianBlur(g, (0, 0), 9.0) for g in grays]
    criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 60, 1e-5)

    s1_frames = np.empty_like(frames)
    s1_grays_u8 = []
    anchor_updates = 0

    if camera_mode == "static_tripod":
        # === STAGE 1A: 6-DOF Global Affine Lock (eliminates translation + rotation + scale breathing!) ===
        if args.anchor_source:
            anchor_rgb = load_reference_rgb(Path(args.anchor_source).resolve(), W, H)
            anchor_g = cv2.cvtColor(anchor_rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
            anchor_hp = anchor_g - cv2.GaussianBlur(anchor_g, (0, 0), 9.0)
        else:
            anchor_rgb = frames[0]
            anchor_hp = hp_grays[0].copy()

        ahp_s = cv2.resize(anchor_hp, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
        smask_s = cv2.resize(static_mask, (W // 2, H // 2), interpolation=cv2.INTER_NEAREST)
        last_w = np.eye(2, 3, dtype=np.float32)

        for i in range(N):
            hpi_s = cv2.resize(hp_grays[i], (W // 2, H // 2), interpolation=cv2.INTER_AREA)
            w = last_w.copy()
            cc = 0.0
            try:
                cc, w = cv2.findTransformECC(ahp_s, hpi_s, w, cv2.MOTION_AFFINE, criteria, inputMask=smask_s)
            except cv2.error:
                cc = 0.0

            scale_x = float(np.hypot(w[0, 0], w[1, 0]))
            tx_full = float(w[0, 2]) * 2.0
            ty_full = float(w[1, 2]) * 2.0
            if cc < 0.42 or not (0.96 <= scale_x <= 1.04) or abs(tx_full) > 24.0 or abs(ty_full) > 24.0:
                w = last_w.copy()
                anchor_updates += 1
            else:
                last_w = w.copy()

            w_full = last_w.copy()
            w_full[0, 2] *= 2.0
            w_full[1, 2] *= 2.0
            warped = cv2.warpAffine(
                frames[i],
                w_full,
                (W, H),
                flags=cv2.INTER_LANCZOS4 + cv2.WARP_INVERSE_MAP,
                borderMode=cv2.BORDER_REPLICATE,
            )
            s1_frames[i] = warped
            s1_grays_u8.append(cv2.cvtColor(warped, cv2.COLOR_RGB2GRAY))
    else:
        # === STAGE 1B: Smooth Cinema Dolly / Zoom Trajectory Filter ===
        s1_frames[0] = frames[0]
        s1_grays_u8.append(grays_u8[0].copy())
        sm_x = gaussian_smooth_1d(cum_x, sigma=10.0)
        sm_y = gaussian_smooth_1d(cum_y, sigma=10.0)
        sm_a = gaussian_smooth_1d(cum_a, sigma=10.0)
        sm_ls = gaussian_smooth_1d(cum_ls, sigma=10.0)
        for i in range(1, N):
            corr_dx = float(np.clip(sm_x[i] - cum_x[i], -12.0, 12.0))
            corr_dy = float(np.clip(sm_y[i] - cum_y[i], -12.0, 12.0))
            corr_da = float(np.clip(sm_a[i] - cum_a[i], -0.02, 0.02))
            corr_ls = float(np.clip(sm_ls[i] - cum_ls[i], -0.02, 0.02))
            M = build_similarity_matrix(corr_dx, corr_dy, corr_da, corr_ls, W, H)
            warped = cv2.warpAffine(frames[i], M, (W, H), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
            s1_frames[i] = warped
            s1_grays_u8.append(cv2.cvtColor(warped, cv2.COLOR_RGB2GRAY))

    # === STAGE 2: Ghost-Free Static Plate Freeze + 5-Frame DIS Motion-Compensated De-Boil ===
    moving_ghost_p99 = 0.0
    if camera_mode == "static_tripod":
        dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        dis.setFinestScale(1)
        grid_x, grid_y = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
        s2_frames = np.empty_like(s1_frames)

        # Clean static background plate (shared plate if supplied, else shot temporal median)
        if args.shared_bg:
            bg_rgb = load_reference_rgb(Path(args.shared_bg).resolve(), W, H).astype(np.float32)
        else:
            bg_stride = max(1, N // 29)
            bg_rgb = np.median(s1_frames[::bg_stride], axis=0).astype(np.float32)
        if args.save_bg:
            save_bg_path = Path(args.save_bg).resolve()
            save_bg_path.parent.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(save_bg_path), cv2.cvtColor(np.clip(bg_rgb, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR))
        bg_low = cv2.GaussianBlur(bg_rgb, (0, 0), 25.0) + 6.0
        freeze_strength = float(np.clip(args.bg_freeze, 0.0, 1.0))

        # === GHOST-FREE GATE (shot-wide blurred temporal range!) ===
        # Any pixel traversed by a leaning/moving actor has large (p95 - p05) across the shot.
        # Marking it static_eligible = 0 guarantees bg_rgb (which may have an upright actor baked in)
        # is NEVER blended onto newly exposed background behind a moving actor -> ZERO GHOST TRAILS!
        range_stride = max(1, N // 36)
        blur_samples = np.stack(
            [cv2.GaussianBlur(s1_frames[k].astype(np.float32), (0, 0), 2.5) for k in range(0, N, range_stride)],
            axis=0,
        )
        p95 = np.percentile(blur_samples, 95, axis=0)
        p05 = np.percentile(blur_samples, 5, axis=0)
        temp_range = np.max(p95 - p05, axis=2)

        ever_moved = np.clip((temp_range - 11.0) / 10.0, 0.0, 1.0).astype(np.float32)
        ever_moved = cv2.dilate(ever_moved, np.ones((21, 21), np.uint8))
        ever_moved = cv2.GaussianBlur(ever_moved, (0, 0), 9.0)
        static_eligible = np.clip(1.0 - ever_moved, 0.0, 1.0)

        s1_g_blur = [cv2.GaussianBlur(g.astype(np.float32), (0, 0), 2.0) for g in s1_grays_u8]
        raw_dyn_masks = []
        if freeze_strength > 0.0:
            for i in range(N):
                f_flt = s1_frames[i].astype(np.float32)
                f_low = cv2.GaussianBlur(f_flt, (0, 0), 25.0) + 6.0
                ratio = np.clip(f_low / bg_low, 0.25, 4.0)
                bg_rel = np.clip(bg_rgb * ratio, 0.0, 255.0)

                f_b = cv2.GaussianBlur(f_flt, (0, 0), 3.0)
                r_b = cv2.GaussianBlur(bg_rel, (0, 0), 3.0)
                diff_b = np.max(np.abs(f_b - r_b), axis=2)

                p4 = s1_g_blur[max(0, i - 3)]
                c0 = s1_g_blur[i]
                n4 = s1_g_blur[min(N - 1, i + 3)]
                tdiff = np.maximum(np.abs(c0 - p4), np.abs(c0 - n4))

                m1 = np.clip((diff_b - 9.5) / 9.0, 0.0, 1.0)
                m2 = np.clip((tdiff - 6.0) / 7.0, 0.0, 1.0)
                m = np.maximum(m1, m2)
                m = cv2.dilate(m, np.ones((15, 15), np.uint8))
                m = cv2.GaussianBlur(m, (0, 0), 7.0)
                raw_dyn_masks.append(m)

        # Optional deterministic ROI & polygonal architecture locks (with foreground limb occlusion protection)
        roi_plate_rgb = None
        roi_plate_low = None
        roi_alpha_mask = None
        if rois or polygons:
            if args.lock_roi_source:
                roi_plate_rgb = load_reference_rgb(Path(args.lock_roi_source).resolve(), W, H).astype(np.float32)
            elif args.anchor_source:
                roi_plate_rgb = load_reference_rgb(Path(args.anchor_source).resolve(), W, H).astype(np.float32)
            else:
                roi_plate_rgb = s1_frames[0].astype(np.float32)
            roi_plate_low = cv2.GaussianBlur(roi_plate_rgb, (0, 0), 25.0) + 6.0
            roi_alpha_mask = np.zeros((H, W), dtype=np.float32)
            for rx, ry, rw, rh in rois:
                x0 = max(0, rx)
                y0 = max(0, ry)
                x1 = min(W, rx + rw)
                y1 = min(H, ry + rh)
                roi_alpha_mask[y0:y1, x0:x1] = 1.0
            for poly in polygons:
                pts_arr = np.array(
                    [[int(px), int(py)] for px, py in poly],
                    dtype=np.int32,
                ).reshape((-1, 1, 2))
                cv2.fillPoly(roi_alpha_mask, [pts_arr], 1.0)
            roi_alpha_mask = cv2.GaussianBlur(roi_alpha_mask, (0, 0), 6.0)
            roi_border_ring = (cv2.dilate((roi_alpha_mask > 0.2).astype(np.uint8), np.ones((25, 25), np.uint8)) > 0) & (roi_alpha_mask < 0.1) & (static_eligible > 0.5)
        else:
            roi_border_ring = None

        mc_weights = [(-2, 0.16), (-1, 0.24), (0, 0.34), (1, 0.24), (2, 0.16)]
        ghost_deltas = []

        for i in range(N):
            cur = s1_frames[i].astype(np.float32)
            if args.mc_deboil == "on":
                cur_g = s1_grays_u8[i]
                acc = cur * 0.34
                w_acc = np.full((H, W, 1), 0.34, dtype=np.float32)
                for dt, bw in mc_weights:
                    if dt == 0:
                        continue
                    j = int(np.clip(i + dt, 0, N - 1))
                    if j == i:
                        acc += cur * bw
                        w_acc += bw
                        continue
                    flow = dis.calc(cur_g, s1_grays_u8[j], None)
                    warped_j = cv2.remap(
                        s1_frames[j],
                        grid_x + flow[..., 0],
                        grid_y + flow[..., 1],
                        interpolation=cv2.INTER_LINEAR,
                        borderMode=cv2.BORDER_REPLICATE,
                    ).astype(np.float32)
                    # Tight occlusion gate (16.0): keeps fast lip-sync, blinks & leaning edges trail-free
                    err = np.max(np.abs(warped_j - cur), axis=2)
                    occ = np.clip((16.0 - err) / 10.0, 0.0, 1.0)[..., None]
                    we = bw * occ
                    acc += warped_j * we
                    w_acc += we
                mc = acc / w_acc
            else:
                mc = cur

            if freeze_strength > 0.0:
                lo, hi = max(0, i - 4), min(N, i + 5)
                dyn_m = np.clip(np.mean(raw_dyn_masks[lo:hi], axis=0), 0.0, 1.0)
                bg_weight = (1.0 - dyn_m) * static_eligible * freeze_strength

                f_low = cv2.GaussianBlur(mc, (0, 0), 25.0) + 6.0
                ratio = np.clip(f_low / bg_low, 0.25, 4.0)
                bg_rel = np.clip(bg_rgb * ratio, 0.0, 255.0)
                final = mc * (1.0 - bg_weight[..., None]) + bg_rel * bg_weight[..., None]
            else:
                final = mc

            # Apply deterministic illumination-adapted ROI/polygon locks with foreground occlusion protection:
            # 1) Estimate global illumination ratio from stable border pixels (never self-adapts to an occluding torso/coat).
            # 2) Gate static dark/bright/warm occluders by `ever_moved` or local temporal motion so warped background
            #    architecture edges stay locked while moving foreground hands/arms pass through intact.
            if roi_alpha_mask is not None and roi_plate_rgb is not None and roi_plate_low is not None:
                if roi_border_ring is not None and np.any(roi_border_ring):
                    cur_ring_med = float(np.median(final[roi_border_ring])) + 6.0
                    ref_ring_med = float(np.median(roi_plate_rgb[roi_border_ring])) + 6.0
                    global_gain = float(np.clip(cur_ring_med / ref_ring_med, 0.55, 1.85))
                    roi_rel = np.clip(roi_plate_rgb * global_gain, 0.0, 255.0)
                else:
                    f_low = cv2.GaussianBlur(final, (0, 0), 25.0) + 6.0
                    roi_ratio = np.clip(f_low / roi_plate_low, 0.55, 1.85)
                    roi_rel = np.clip(roi_plate_rgb * roi_ratio, 0.0, 255.0)

                chroma = np.max(cur, axis=2) - np.min(cur, axis=2)
                is_luminous_fx = (chroma > 55.0) & (np.max(cur, axis=2) > 155.0)
                fx_boost = np.where(is_luminous_fx, np.clip((np.max(cur - roi_rel, axis=2) - 45.0) / 30.0, 0.0, 1.0), 0.0).astype(np.float32)

                cur_b3 = cv2.GaussianBlur(cur, (0, 0), 3.0)
                roi_b3 = cv2.GaussianBlur(roi_rel, (0, 0), 3.0)
                p3 = s1_g_blur[max(0, i - 3)]
                c0 = s1_g_blur[i]
                n3 = s1_g_blur[min(N - 1, i + 3)]
                local_motion = np.maximum(np.abs(c0 - p3), np.abs(c0 - n3))
                motion_gate = np.maximum(ever_moved, np.clip((local_motion - 4.0) / 6.0, 0.0, 1.0)).astype(np.float32)

                fg_dark_occ = np.clip((np.mean(roi_b3 - cur_b3, axis=2) - 20.0) / 16.0, 0.0, 1.0).astype(np.float32) * motion_gate
                fg_bright_occ = np.clip((np.mean(cur_b3 - roi_b3, axis=2) - 18.0) / 14.0, 0.0, 1.0).astype(np.float32) * motion_gate
                red_delta = (cur_b3[:, :, 0] - cur_b3[:, :, 1]) - (roi_b3[:, :, 0] - roi_b3[:, :, 1])
                fg_red_occ = np.clip((red_delta - 14.0) / 14.0, 0.0, 1.0).astype(np.float32) * motion_gate
                color_diff = np.max(np.abs(cur_b3 - roi_b3), axis=2)
                fg_move_occ = (
                    np.clip((color_diff - 22.0) / 16.0, 0.0, 1.0)
                    * np.clip((local_motion - 4.5) / 6.0, 0.0, 1.0)
                ).astype(np.float32)
                fg_pass = np.maximum(
                    np.maximum(fx_boost, fg_move_occ),
                    np.maximum(fg_dark_occ, np.maximum(fg_bright_occ, fg_red_occ)),
                )
                fg_pass = cv2.dilate(fg_pass, np.ones((9, 9), np.uint8))
                fg_pass = cv2.GaussianBlur(fg_pass, (0, 0), 3.5)
                eff_roi = roi_alpha_mask * (1.0 - fg_pass)
                final = final * (1.0 - eff_roi[..., None]) + roi_rel * eff_roi[..., None]

            s2_frames[i] = np.clip(final, 0.0, 255.0).astype(np.uint8)

            if i % 10 == 0 and np.any(ever_moved > 0.7):
                mv_mask = ever_moved > 0.7
                if roi_alpha_mask is not None:
                    mv_mask = mv_mask & (roi_alpha_mask < 0.05)
                if np.any(mv_mask):
                    d_mv = np.max(np.abs(final[mv_mask] - cur[mv_mask]), axis=1)
                    ghost_deltas.append(float(np.percentile(d_mv, 99)))

        moving_ghost_p99 = round(float(np.max(ghost_deltas)) if ghost_deltas else 0.0, 2)
    else:
        roi_alpha_mask = None
        s2_frames = s1_frames

    skipped_options: list[str] = []
    if camera_mode != "static_tripod":
        if rois:
            skipped_options.append("lock_rois")
        if polygons:
            skipped_options.append("lock_polygons")
        if args.shared_bg:
            skipped_options.append("shared_bg")
        if args.save_bg:
            skipped_options.append("save_bg")
        if args.mc_deboil == "on":
            skipped_options.append("mc_deboil")
        if skipped_options:
            print(
                f"Warning: camera_mode={camera_mode} skipped static-tripod options: {', '.join(skipped_options)}",
                file=sys.stderr,
            )

    # === STAGE 3: Motion-Adaptive Temporal De-Boil + BT.709 H.264 Encode ===
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cmd_enc = [
        "ffmpeg",
        "-y",
        "-v",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{W}x{H}",
        "-r",
        fps_str,
        "-i",
        "-",
        "-i",
        str(in_path),
        "-map",
        "0:v:0",
    ]
    if info["has_audio"]:
        cmd_enc += ["-map", "1:a:0"]
    vf_parts = ["scale=out_color_matrix=bt709:out_range=tv"]
    vf = DEBOIL_PRESETS[args.deboil]
    if vf:
        vf_parts.append(vf)
    cmd_enc += ["-vf", ",".join(vf_parts)]
    cmd_enc += [
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        str(args.crf),
        "-pix_fmt",
        "yuv420p",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-color_range",
        "tv",
    ]
    if info["has_audio"]:
        cmd_enc += ["-c:a", "copy"]
    cmd_enc += ["-threads", "0", "-shortest", "-movflags", "+faststart", str(out_path)]

    proc = subprocess.Popen(cmd_enc, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    try:
        for i in range(len(s2_frames)):
            proc.stdin.write(s2_frames[i].tobytes())
        proc.stdin.close()
    except BrokenPipeError:
        pass
    if proc.wait() != 0:
        print("ffmpeg stabilization encode failed", file=sys.stderr)
        return 1

    # === VERIFY BEFORE VS AFTER METRICS ===
    out_raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(out_path), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        check=True,
        capture_output=True,
    ).stdout
    f_out = np.frombuffer(out_raw, dtype=np.uint8).reshape(-1, H, W, 3)
    out_grays_u8 = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY) for f in f_out]
    out_grays = [g.astype(np.float32) for g in out_grays_u8]
    out_hp = [g - cv2.GaussianBlur(g, (0, 0), 9.0) for g in out_grays]

    m_sub = static_mask[::2, ::2] > 0
    if not np.any(m_sub):
        m_sub = np.ones_like(m_sub, dtype=bool)
    raw_sub = frames[:, ::2, ::2, :].astype(np.float32)
    s1_sub = s1_frames[:, ::2, ::2, :].astype(np.float32)
    out_sub = f_out[:, ::2, ::2, :].astype(np.float32)
    raw_mad = float(np.abs(raw_sub[1:, m_sub] - raw_sub[:-1, m_sub]).mean()) if len(raw_sub) > 1 else 0.0
    s1_mad = float(np.abs(s1_sub[1:, m_sub] - s1_sub[:-1, m_sub]).mean()) if len(s1_sub) > 1 else 0.0
    out_mad = float(np.abs(out_sub[1:, m_sub] - out_sub[:-1, m_sub]).mean()) if len(out_sub) > 1 else 0.0

    lock_zone_mad_raw = None
    lock_zone_mad_out = None
    if roi_alpha_mask is not None:
        lm_sub = roi_alpha_mask[::2, ::2] > 0.5
        if np.any(lm_sub) and len(raw_sub) > 1 and len(out_sub) > 1:
            lock_zone_mad_raw = round(float(np.abs(raw_sub[1:, lm_sub] - raw_sub[:-1, lm_sub]).mean()), 4)
            lock_zone_mad_out = round(float(np.abs(out_sub[1:, lm_sub] - out_sub[:-1, lm_sub]).mean()), 4)

    adj_tx, adj_ty = [], []
    drift_samples = []
    if camera_mode == "static_tripod":
        for i in range(1, min(N, len(out_hp))):
            w = np.eye(2, 3, dtype=np.float32)
            try:
                _, w = cv2.findTransformECC(
                    out_hp[i - 1], out_hp[i], w, cv2.MOTION_TRANSLATION, criteria, inputMask=static_mask
                )
                adj_tx.append(float(w[0, 2]))
                adj_ty.append(float(w[1, 2]))
            except cv2.error:
                pass
        for i in range(10, min(N, len(out_hp)), 20):
            w = np.eye(2, 3, dtype=np.float32)
            try:
                _, w = cv2.findTransformECC(
                    out_hp[0], out_hp[i], w, cv2.MOTION_TRANSLATION, criteria, inputMask=static_mask
                )
                drift_samples.append({"frame": i, "dx": round(float(w[0, 2]), 3), "dy": round(float(w[1, 2]), 3)})
            except cv2.error:
                pass
    else:
        odx, ody, _, _ = estimate_frame_to_frame_motion(out_grays_u8, W, H, mask_u8=static_mask)
        adj_tx = list(np.diff(odx[1:])) if len(odx) > 2 else []
        adj_ty = list(np.diff(ody[1:])) if len(ody) > 2 else []

    audit = {
        "version": STABILIZER_VERSION,
        "backend": STABILIZER_BACKEND,
        "in": str(in_path),
        "out": str(out_path),
        "frames": N,
        "camera_mode": camera_mode,
        "bg_freeze": args.bg_freeze if camera_mode == "static_tripod" else 0.0,
        "mc_deboil": args.mc_deboil if camera_mode == "static_tripod" else "off",
        "raw_max_drift_px": round(max_drift, 3),
        "raw_max_scale_delta": round(max_scale_delta, 4),
        "deboil": args.deboil,
        "elapsed_sec": round(time.time() - t0, 2),
        "static_mask_coverage_pct": round(mask_coverage * 100.0, 1),
        "anchor_fallbacks": anchor_updates,
        "static_mask_mad_raw": round(raw_mad, 3),
        "static_mask_mad_stage1": round(s1_mad, 3),
        "static_mask_mad_out": round(out_mad, 3),
        "mad_reduction_pct": round((1.0 - out_mad / max(raw_mad, 1e-6)) * 100.0, 1),
        "residual_adj_tx_std_px": round(float(np.std(adj_tx)) if adj_tx else 0.0, 4),
        "residual_adj_tx_max_px": round(float(np.max(np.abs(adj_tx))) if adj_tx else 0.0, 4),
        "residual_adj_ty_std_px": round(float(np.std(adj_ty)) if adj_ty else 0.0, 4),
        "moving_zone_ghost_p99": moving_ghost_p99,
        "drift_vs_f0_samples": drift_samples,
    }
    if lock_zone_mad_raw is not None:
        audit["lock_zone_mad_raw"] = lock_zone_mad_raw
        audit["lock_zone_mad_out"] = lock_zone_mad_out
    if skipped_options:
        audit["skipped_options"] = skipped_options

    if args.audit_json:
        ap = Path(args.audit_json).resolve()
        ap.parent.mkdir(parents=True, exist_ok=True)
        ap.write_text(json.dumps(audit, indent=2) + "\n", encoding="utf-8")

    print(
        f"Stabilized v4 {in_path.name} -> {out_path.name} ({N}f, {audit['elapsed_sec']}s, mode={camera_mode}, "
        f"freeze={audit['bg_freeze']}, mc={audit['mc_deboil']}, drift={audit['raw_max_drift_px']}px): "
        f"static MAD {audit['static_mask_mad_raw']} -> {audit['static_mask_mad_out']} ({-audit['mad_reduction_pct']}%), "
        f"tx std={audit['residual_adj_tx_std_px']}px, ghost_p99={moving_ghost_p99}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
