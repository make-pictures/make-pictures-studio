#!/usr/bin/env python3
"""v3 3-stage 6-DOF affine camera lock + trajectory smoothing + 25-frame long-window DIS micro-de-jitter + motion-adaptive de-boil for AI cinema shots."""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

STABILIZER_VERSION = "v3"
STABILIZER_BACKEND = "opencv_v3"

DEBOIL_PRESETS = {
    "off": "",
    "mild": "atadenoise=0a=0.05:0b=0.11:1a=0.05:1b=0.11:2a=0.05:2b=0.11:s=9",
    "medium": "atadenoise=0a=0.06:0b=0.14:1a=0.06:1b=0.14:2a=0.06:2b=0.14:s=11",
}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Remove Omni subpixel jitter, affine breathing, camera shake, and 2D contour boil while keeping moving characters sharp."
    )
    p.add_argument("--in", dest="in_path", required=True, help="Input MP4 video path")
    p.add_argument("--out", dest="out_path", required=True, help="Output stabilized MP4 path")
    p.add_argument(
        "--deboil",
        choices=["off", "mild", "medium"],
        default="mild",
        help="Temporal de-boil preset (default: mild)",
    )
    p.add_argument("--crf", type=int, default=16, help="x264 CRF quality (default: 16)")
    p.add_argument("--audit-json", default="", help="Optional JSON path to save before/after jitter metrics")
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


def gaussian_smooth_1d(arr, sigma: float = 8.0):
    import numpy as np

    radius = max(1, int(round(3.0 * sigma)))
    x = np.arange(-radius, radius + 1, dtype=np.float64)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= k.sum()
    padded = np.pad(arr.astype(np.float64), radius, mode="edge")
    return np.convolve(padded, k, mode="valid")


def estimate_frame_to_frame_motion(grays_u8, W: int, H: int):
    """Estimate frame-to-frame similarity motion (dx, dy, da, dlog_s) via LK sparse tracking + RANSAC."""
    import cv2
    import numpy as np

    N = len(grays_u8)
    dxs = np.zeros(N, dtype=np.float64)
    dys = np.zeros(N, dtype=np.float64)
    das = np.zeros(N, dtype=np.float64)
    dls = np.zeros(N, dtype=np.float64)

    # Downscale 2x for fast, robust feature tracking
    small = [cv2.resize(g, (W // 2, H // 2), interpolation=cv2.INTER_AREA) for g in grays_u8]
    lk_params = dict(winSize=(21, 21), maxLevel=3, criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))

    for i in range(1, N):
        pts0 = cv2.goodFeaturesToTrack(small[i - 1], maxCorners=260, qualityLevel=0.01, minDistance=20, blockSize=5)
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
        # Convert translation around image center (W/2, H/2)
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


def affine_center_translation(w, W: int, H: int):
    cx, cy = W * 0.5, H * 0.5
    a, b, tx = float(w[0, 0]), float(w[0, 1]), float(w[0, 2])
    c, d, ty = float(w[1, 0]), float(w[1, 1]), float(w[1, 2])
    tx_c = (a * cx + b * cy + tx) - cx
    ty_c = (c * cx + d * cy + ty) - cy
    return tx_c, ty_c


def is_valid_affine_warp(w, W: int, H: int) -> bool:
    """Validate 6-DOF affine warp sanity bounds: scale in [0.97, 1.03], |tx|,|ty| <= 16.0, |rot| <= 0.03 rad."""
    import numpy as np

    if w is None or w.shape != (2, 3) or not bool(np.all(np.isfinite(w))):
        return False
    a, b = float(w[0, 0]), float(w[0, 1])
    c, d = float(w[1, 0]), float(w[1, 1])
    sx = float(np.hypot(a, c))
    sy = float(np.hypot(b, d))
    if not (0.97 <= sx <= 1.03 and 0.97 <= sy <= 1.03):
        return False
    rot = float(np.arctan2(c, a))
    if abs(rot) > 0.03:
        return False
    tx_c, ty_c = affine_center_translation(w, W, H)
    if abs(tx_c) > 16.0 or abs(ty_c) > 16.0:
        return False
    return True


def project_to_euclidean(w, W: int, H: int):
    """Project a 2x3 affine matrix onto a pure Euclidean (rotation + translation) matrix preserving center shift."""
    import numpy as np

    tx_c, ty_c = affine_center_translation(w, W, H)
    rot = float(np.arctan2(float(w[1, 0]), float(w[0, 0])))
    rot = float(np.clip(rot, -0.03, 0.03))
    tx_c = float(np.clip(tx_c, -16.0, 16.0))
    ty_c = float(np.clip(ty_c, -16.0, 16.0))
    return build_similarity_matrix(tx_c, ty_c, rot, 0.0, W, H)


def compute_corner_displacements(w, W: int, H: int):
    """Project the 4 image corners through 2x3 warp w and return their Euclidean pixel displacements."""
    import numpy as np

    corners = (
        (0.0, 0.0),
        (float(W), 0.0),
        (0.0, float(H)),
        (float(W), float(H)),
    )
    a, b, tx = float(w[0, 0]), float(w[0, 1]), float(w[0, 2])
    c, d, ty = float(w[1, 0]), float(w[1, 1]), float(w[1, 2])
    disps = []
    for x, y in corners:
        nx = a * x + b * y + tx
        ny = c * x + d * y + ty
        disps.append(float(np.hypot(nx - x, ny - y)))
    return disps


def main() -> int:
    args = parse_args()
    in_path = Path(args.in_path).resolve()
    out_path = Path(args.out_path).resolve()
    if not in_path.exists():
        print(f"Missing --in file: {in_path}", file=sys.stderr)
        return 1

    plan = {
        "version": STABILIZER_VERSION,
        "backend": STABILIZER_BACKEND,
        "in": str(in_path),
        "out": str(out_path),
        "deboil": args.deboil,
        "deboil_filter": DEBOIL_PRESETS[args.deboil],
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

    # === CLASSIFY CAMERA MOTION: STATIC TRIPOD VS INTENTIONAL ZOOM/PAN ===
    dxs, dys, das, dls = estimate_frame_to_frame_motion(grays_u8, W, H)
    cum_x = np.cumsum(dxs)
    cum_y = np.cumsum(dys)
    cum_a = np.cumsum(das)
    cum_ls = np.cumsum(dls)
    max_drift = float(max(np.ptp(cum_x), np.ptp(cum_y)))
    max_scale_delta = float(np.ptp(np.exp(cum_ls)))
    camera_mode = "static_tripod" if (max_scale_delta < 0.015 and max_drift < 12.0) else "smooth_trajectory"

    # === AUTO STATIC-BACKGROUND MASK ===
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

    hp_grays = [g - cv2.GaussianBlur(g, (0, 0), 9.0) for g in grays]
    criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 60, 1e-5)

    s1_frames = np.empty_like(frames)
    s1_frames[0] = frames[0]
    s1_grays = [grays[0].copy()]
    applied_tx, applied_ty = [0.0], [0.0]
    anchor_updates = 0
    euclidean_fallbacks = 0

    if camera_mode == "static_tripod":
        # === STAGE 1A (v3): 6-DOF MOTION_AFFINE Global Lock + MOTION_EUCLIDEAN fallback + warm-start (ZERO snap-to-identity) ===
        anchor_hp = hp_grays[0].copy()
        last_warp = np.eye(2, 3, dtype=np.float32)
        for i in range(1, N):
            w_aff = last_warp.copy()
            cc_aff = 0.0
            try:
                cc_aff, w_aff = cv2.findTransformECC(
                    anchor_hp, hp_grays[i], w_aff, cv2.MOTION_AFFINE, criteria, inputMask=static_mask
                )
            except cv2.error:
                cc_aff = 0.0

            if cc_aff >= 0.50 and is_valid_affine_warp(w_aff, W, H):
                w = w_aff
                last_warp = w.copy()
            else:
                # Fallback to 3-DOF MOTION_EUCLIDEAN before holding last_warp
                w_euc = project_to_euclidean(last_warp, W, H)
                cc_euc = 0.0
                try:
                    cc_euc, w_euc = cv2.findTransformECC(
                        anchor_hp, hp_grays[i], w_euc, cv2.MOTION_EUCLIDEAN, criteria, inputMask=static_mask
                    )
                except cv2.error:
                    cc_euc = 0.0

                if cc_euc >= 0.50 and is_valid_affine_warp(w_euc, W, H):
                    w = w_euc
                    last_warp = w.copy()
                    euclidean_fallbacks += 1
                else:
                    # Hold previous locked matrix instead of snapping to identity
                    w = last_warp.copy()
                    anchor_updates += 1

            tx_c, ty_c = affine_center_translation(w, W, H)
            applied_tx.append(tx_c)
            applied_ty.append(ty_c)
            warped = cv2.warpAffine(
                frames[i], w, (W, H), flags=cv2.INTER_LANCZOS4 + cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE
            )
            s1_frames[i] = warped
            s1_grays.append(cv2.cvtColor(warped, cv2.COLOR_RGB2GRAY).astype(np.float32))
    else:
        # === STAGE 1B: Smooth Cinema Dolly / Zoom Trajectory Filter (removes high-freq shake without fighting zoom!) ===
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
            applied_tx.append(corr_dx)
            applied_ty.append(corr_dy)
            warped = cv2.warpAffine(frames[i], M, (W, H), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
            s1_frames[i] = warped
            s1_grays.append(cv2.cvtColor(warped, cv2.COLOR_RGB2GRAY).astype(np.float32))

    # === STAGE 2 (v3): 25-Frame Long-Window Median DIS Elastic Micro-De-Jitter ===
    # For static_tripod shots, cancel slow 0.5-2Hz wall breathing and local contour wobble against a 25-frame
    # temporal median (subsampled by stride 2 if N > 24 for speed) with expanded flow gate (1.5..3.5px) and
    # luminance-change gate (14..30) so lighting transitions and actors stay crisp.
    if camera_mode == "static_tripod":
        dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        dis.setFinestScale(1)
        g_stack = np.stack([g.astype(np.uint8) for g in s1_grays], axis=0)
        grid_x, grid_y = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
        s2_frames = np.empty_like(s1_frames)
        stride = 2 if N > 24 else 1

        for i in range(N):
            lo = max(0, i - 12)
            hi = min(N, i + 13)
            med_g = np.median(g_stack[lo:hi:stride], axis=0).astype(np.uint8)
            flow = dis.calc(med_g, g_stack[i], None)
            flow[..., 0] = cv2.GaussianBlur(flow[..., 0], (0, 0), 2.5)
            flow[..., 1] = cv2.GaussianBlur(flow[..., 1], (0, 0), 2.5)
            mag = np.hypot(flow[..., 0], flow[..., 1])
            gate = np.clip((3.5 - mag) / (3.5 - 1.5), 0.0, 1.0)
            diff_g = np.abs(g_stack[i].astype(np.float32) - med_g.astype(np.float32))
            diff_gate = np.clip((30.0 - diff_g) / (30.0 - 14.0), 0.0, 1.0)
            w_map = gate * diff_gate
            map_x = grid_x + flow[..., 0] * w_map
            map_y = grid_y + flow[..., 1] * w_map
            s2_frames[i] = cv2.remap(
                s1_frames[i], map_x, map_y, interpolation=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
            )
    else:
        s2_frames = s1_frames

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
    vf = DEBOIL_PRESETS[args.deboil]
    if vf:
        cmd_enc += ["-vf", vf]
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
    proc.stdin.write(s2_frames.tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        print("ffmpeg stabilization encode failed", file=sys.stderr)
        return 1

    # === VERIFY BEFORE VS AFTER METRICS + HONEST 4-CORNER AFFINE JITTER AUDIT ===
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
    raw_sub = frames[:, ::2, ::2, :].astype(np.float32)
    s1_sub = s1_frames[:, ::2, ::2, :].astype(np.float32)
    out_sub = f_out[:, ::2, ::2, :].astype(np.float32)
    raw_mad = float(np.abs(raw_sub[1:, m_sub] - raw_sub[:-1, m_sub]).mean())
    s1_mad = float(np.abs(s1_sub[1:, m_sub] - s1_sub[:-1, m_sub]).mean())
    out_mad = float(np.abs(out_sub[1:, m_sub] - out_sub[:-1, m_sub]).mean())

    adj_tx, adj_ty = [], []
    corner_disps = []
    drift_samples = []
    if camera_mode == "static_tripod":
        for i in range(1, min(N, len(out_hp))):
            w = np.eye(2, 3, dtype=np.float32)
            ok = False
            try:
                _, w = cv2.findTransformECC(
                    out_hp[i - 1], out_hp[i], w, cv2.MOTION_AFFINE, criteria, inputMask=static_mask
                )
                ok = True
            except cv2.error:
                w = np.eye(2, 3, dtype=np.float32)
                try:
                    _, w = cv2.findTransformECC(
                        out_hp[i - 1], out_hp[i], w, cv2.MOTION_EUCLIDEAN, criteria, inputMask=static_mask
                    )
                    ok = True
                except cv2.error:
                    ok = False
            if ok:
                tx_c, ty_c = affine_center_translation(w, W, H)
                adj_tx.append(tx_c)
                adj_ty.append(ty_c)
                corner_disps.extend(compute_corner_displacements(w, W, H))
        for i in range(10, min(N, len(out_hp)), 20):
            w = np.eye(2, 3, dtype=np.float32)
            try:
                _, w = cv2.findTransformECC(
                    out_hp[0], out_hp[i], w, cv2.MOTION_AFFINE, criteria, inputMask=static_mask
                )
                tx_c, ty_c = affine_center_translation(w, W, H)
                drift_samples.append({"frame": i, "dx": round(tx_c, 3), "dy": round(ty_c, 3)})
            except cv2.error:
                pass
    else:
        # Measure high-frequency jitter (second derivative of smooth trajectory) + 4-corner displacement
        odx, ody, oda, odls = estimate_frame_to_frame_motion(out_grays_u8, W, H)
        ddx = np.diff(odx)
        ddy = np.diff(ody)
        dda = np.diff(oda)
        ddls = np.diff(odls)
        adj_tx = list(ddx)
        adj_ty = list(ddy)
        for k in range(len(ddx)):
            M_res = build_similarity_matrix(float(ddx[k]), float(ddy[k]), float(dda[k]), float(ddls[k]), W, H)
            corner_disps.extend(compute_corner_displacements(M_res, W, H))

    audit = {
        "version": STABILIZER_VERSION,
        "backend": STABILIZER_BACKEND,
        "in": str(in_path),
        "out": str(out_path),
        "frames": N,
        "camera_mode": camera_mode,
        "raw_max_drift_px": round(max_drift, 3),
        "raw_max_scale_delta": round(max_scale_delta, 4),
        "deboil": args.deboil,
        "elapsed_sec": round(time.time() - t0, 2),
        "static_mask_coverage_pct": round(mask_coverage * 100.0, 1),
        "anchor_fallbacks": anchor_updates,
        "euclidean_fallbacks": euclidean_fallbacks,
        "static_mask_mad_raw": round(raw_mad, 3),
        "static_mask_mad_stage1": round(s1_mad, 3),
        "static_mask_mad_out": round(out_mad, 3),
        "mad_reduction_pct": round((1.0 - out_mad / max(raw_mad, 1e-6)) * 100.0, 1),
        "residual_adj_tx_std_px": round(float(np.std(adj_tx)) if adj_tx else 0.0, 4),
        "residual_adj_tx_max_px": round(float(np.max(np.abs(adj_tx))) if adj_tx else 0.0, 4),
        "residual_adj_ty_std_px": round(float(np.std(adj_ty)) if adj_ty else 0.0, 4),
        "residual_corner_jitter_mean_px": round(float(np.mean(corner_disps)) if corner_disps else 0.0, 4),
        "residual_corner_jitter_max_px": round(float(np.max(corner_disps)) if corner_disps else 0.0, 4),
        "drift_vs_f0_samples": drift_samples,
    }

    if args.audit_json:
        ap = Path(args.audit_json).resolve()
        ap.parent.mkdir(parents=True, exist_ok=True)
        ap.write_text(json.dumps(audit, indent=2) + "\n", encoding="utf-8")

    print(
        f"Stabilized [{STABILIZER_VERSION}] {in_path.name} -> {out_path.name} ({N}f, {audit['elapsed_sec']}s, mode={camera_mode}, "
        f"drift={audit['raw_max_drift_px']}px, scale={audit['raw_max_scale_delta']}): "
        f"static MAD {audit['static_mask_mad_raw']} -> {audit['static_mask_mad_out']} ({-audit['mad_reduction_pct']}%), "
        f"4-corner jitter mean={audit['residual_corner_jitter_mean_px']}px max={audit['residual_corner_jitter_max_px']}px"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
