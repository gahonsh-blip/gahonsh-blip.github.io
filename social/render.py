#!/usr/bin/env python3
"""GAHONSH daily Short renderer v3.0 - International Agency Safe-Zone Edition.

Follows Google YouTube Shorts & Meta Instagram Reels 2026 universal safe zones
(1080x1920 canvas; critical text strictly inside x: 68..888, y: 288..1248)
and Google's ABCD short-form creative framework (Hook -> Proof -> Clear Action).

100% free & automated inside GitHub Actions (.github/workflows/daily-video.yml).
Produces every morning at 08:00 IST:
    social/media/short-YYYY-MM-DD.mp4        15s vertical Short, 1080x1920, H.264
    social/media/short-YYYY-MM-DD-thumb.jpg  auto-extracted thumbnail frame
    social/daily.json                        manifest preserving Apps Script caption fields

Optional free env vars:
    PIXABAY_API_KEY  Free API key from https://pixabay.com/api/docs (primary B-roll)
    PEXELS_API_KEY   Optional secondary fallback
    BRAND_WHATSAPP   Optional override for WhatsApp number
    BRAND_EMAIL      Optional override for Gmail/email
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

IST = timezone(timedelta(hours=5, minutes=30))
W, H = 1080, 1920

# Universal safe zone for BOTH YouTube Shorts (Google Ads Universal Safe Zone)
# and Instagram Reels on a 1080x1920 frame:
#   Top >= 288 px, Bottom >= 672 px (y <= 1248), Left >= 65 px, Right >= 192 px (x <= 888)
SAFE_X1, SAFE_Y1 = 72, 300
SAFE_X2, SAFE_Y2 = 880, 1236
SAFE_W = SAFE_X2 - SAFE_X1  # 808 px

BRAND = "GAHONSH"
SITE = "gahonsh-blip.github.io"
WHATSAPP = os.environ.get("BRAND_WHATSAPP", "+91 88251 83628").strip()
EMAIL = os.environ.get("BRAND_EMAIL", "gahonsh@gmail.com").strip()

# Refined agency palette
DARK_BG = (10, 19, 26)
CARD_BG = (12, 23, 32, 212)
CARD_BORDER = (255, 255, 255, 42)
GOLD = (212, 162, 76)
TEAL = (15, 118, 110)
WHITE = (255, 255, 255)
MUTED = (203, 216, 224)
DIM = (154, 173, 184)

# 8 rotating international B2B creative sets:
# (hook_kicker, hook_headline, proof_title, proof_body, broll_query)
PROOF = [
    (
        "NO SURPRISE BILLING",
        "Tired of invoices that double?",
        "Fixed price. Fixed date.",
        "Written scope before coding starts. You know the exact cost and launch day upfront.",
        "business contract laptop",
    ),
    (
        "FULL OWNERSHIP",
        "Do you actually own your site?",
        "You own everything.",
        "GitHub repo, hosting, database and domain stay in your name from day one.",
        "coding laptop developer",
    ),
    (
        "FAST DELIVERY",
        "Still waiting months to launch?",
        "Shipped in days, not months.",
        "Landing pages go live in 3 days. Custom web apps ship in 2 to 4 weeks.",
        "typing laptop office",
    ),
    (
        "MOBILE PERFORMANCE",
        "Slow sites quietly lose leads.",
        "Built for real mobile speed.",
        "Mobile-first layouts tested on weak networks before we hand them over.",
        "smartphone app scrolling",
    ),
    (
        "DIRECT ACCESS",
        "Done talking to middlemen?",
        "Work directly with the builder.",
        "No account managers or agency delays. Direct daily updates from your developer.",
        "developer working desk",
    ),
    (
        "WRITTEN WARRANTY",
        "Worry about bugs after launch?",
        "7 days of free bug support.",
        "Anything we built that breaks gets fixed at zero extra cost—in writing.",
        "computer code screen",
    ),
    (
        "DATA CLARITY",
        "Spreadsheets that don't match?",
        "Dashboards that reconcile.",
        "Every metric traces cleanly back to a row you can open and audit anytime.",
        "data analytics chart",
    ),
    (
        "GLOBAL DELIVERY",
        "Hiring across time zones?",
        "Global hours. Daily updates.",
        "Serving USA, UK, Gulf, Singapore and Australia with crisp async progress logs.",
        "modern city night",
    ),
]

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/Library/Fonts/Arial Bold.ttf",
]
FONT_REG_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "C:/Windows/Fonts/arial.ttf",
]

USER_AGENT = "Mozilla/5.0 (compatible; GAHONSH-Short-Renderer/3.0)"


def font(size: int, bold: bool = True):
    for path in (FONT_CANDIDATES if bold else FONT_REG_CANDIDATES):
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def wrap(draw, text, fnt, max_w):
    lines, cur = [], ""
    for word in str(text).split():
        trial = (cur + " " + word).strip()
        if draw.textlength(trial, font=fnt) <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def draw_lines(draw, lines, fnt, x, y, fill, spacing=1.22):
    step = int(fnt.size * spacing)
    for line in lines:
        draw.text((x, y), line, font=fnt, fill=fill)
        y += step
    return y


def draw_brand_mark(d: ImageDraw.ImageDraw, label: str):
    """Minimal, understated brand header strictly inside universal safe zone."""
    # Small gold vertical accent + crisp brand wordmark
    d.rectangle([SAFE_X1, SAFE_Y1 + 6, SAFE_X1 + 8, SAFE_Y1 + 38], fill=(*GOLD, 255))
    d.text((SAFE_X1 + 22, SAFE_Y1 + 5), BRAND, font=font(28, True), fill=(*WHITE, 245))
    sep_x = SAFE_X1 + 22 + int(d.textlength(BRAND, font=font(28, True))) + 18
    d.text((sep_x, SAFE_Y1 + 7), f"·  {label}", font=font(24, False), fill=(*DIM, 235))


def draw_vignette(img: Image.Image):
    """Subtle top-to-bottom dark gradient overlay for strong contrast on any B-roll."""
    d = ImageDraw.Draw(img, "RGBA")
    for y in range(0, H, 4):
        # Slightly darker in the central safe zone so typography always reads effortlessly
        if y < 280:
            alpha = 145
        elif y <= 1280:
            alpha = 128
        else:
            alpha = 175
        d.rectangle([0, y, W, y + 4], fill=(8, 16, 22, alpha))


def card_overlay_hook(kicker: str, hook_headline: str) -> Image.Image:
    """Beat 1 (0-4s): Problem/outcome hook—no slow generic company intro."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_vignette(img)
    d = ImageDraw.Draw(img, "RGBA")
    draw_brand_mark(d, kicker)

    # Editorial glass panel strictly inside safe zone
    card_top, card_bot = 430, 1080
    d.rounded_rectangle([SAFE_X1, card_top, SAFE_X2, card_bot], radius=28,
                        fill=CARD_BG, outline=CARD_BORDER, width=2)
    d.rectangle([SAFE_X1 + 48, card_top + 64, SAFE_X1 + 128, card_top + 72], fill=(*GOLD, 255))

    hf = font(74, True)
    lines = wrap(d, hook_headline, hf, SAFE_W - 96)[:4]
    ty = draw_lines(d, lines, hf, SAFE_X1 + 48, card_top + 108, WHITE, spacing=1.18)

    sf = font(30, False)
    draw_lines(d, wrap(d, "Websites  ·  Web Apps  ·  Automation", sf, SAFE_W - 96),
               sf, SAFE_X1 + 48, min(max(ty + 36, card_bot - 120), card_bot - 84), MUTED, spacing=1.2)

    # Subtle bottom-edge indicator strictly inside safe zone
    d.text((SAFE_X1 + 4, 1170), "Swipe? Give it 10 seconds →", font=font(24, False), fill=(*GOLD, 230))
    return img


def card_overlay_proof(title: str, body: str) -> Image.Image:
    """Beat 2 (4-10s): Single clear proof point with clean whitespace."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_vignette(img)
    d = ImageDraw.Draw(img, "RGBA")
    draw_brand_mark(d, "HOW WE WORK")

    card_top, card_bot = 415, 1125
    d.rounded_rectangle([SAFE_X1, card_top, SAFE_X2, card_bot], radius=28,
                        fill=CARD_BG, outline=(*GOLD, 125), width=2)

    d.text((SAFE_X1 + 48, card_top + 56), "01 / VERIFIED STANDARD",
           font=font(22, True), fill=(*GOLD, 240))
    d.rectangle([SAFE_X1 + 48, card_top + 98, SAFE_X1 + 128, card_top + 104], fill=(*GOLD, 255))

    tf = font(68, True)
    ty = draw_lines(d, wrap(d, title, tf, SAFE_W - 96)[:3], tf,
                    SAFE_X1 + 48, card_top + 138, WHITE, spacing=1.18)

    bf = font(34, False)
    draw_lines(d, wrap(d, body, bf, SAFE_W - 96)[:4], bf,
               SAFE_X1 + 48, max(ty + 28, card_top + 360), MUTED, spacing=1.34)

    d.text((SAFE_X1 + 4, 1170), SITE, font=font(24, False), fill=(*DIM, 225))
    return img


def card_overlay_cta() -> Image.Image:
    """Beat 3 (10-15s): Clean executive CTA with direct WhatsApp, Gmail & Website."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_vignette(img)
    d = ImageDraw.Draw(img, "RGBA")
    draw_brand_mark(d, "START A PROJECT")

    card_top, card_bot = 390, 1145
    d.rounded_rectangle([SAFE_X1, card_top, SAFE_X2, card_bot], radius=28,
                        fill=(12, 34, 38, 228), outline=(*GOLD, 165), width=2)

    hf = font(56, True)
    ty = draw_lines(d, wrap(d, "Free live demo before you commit.", hf, SAFE_W - 96)[:2],
                    hf, SAFE_X1 + 48, card_top + 56, WHITE, spacing=1.2)
    d.rectangle([SAFE_X1 + 48, ty + 18, SAFE_X1 + 128, ty + 24], fill=(*GOLD, 255))

    sub_f = font(26, False)
    d.text((SAFE_X1 + 48, ty + 42), "Message us directly — reply within 24 hrs",
           font=sub_f, fill=MUTED)

    # Clean monochrome-tinted contact list strictly inside SAFE_X1..SAFE_X2
    box_top = card_top + 305
    d.rounded_rectangle([SAFE_X1 + 36, box_top, SAFE_X2 - 36, box_top + 312], radius=20,
                        fill=(8, 17, 24, 232), outline=(255, 255, 255, 50), width=1)

    rows = [
        ("WHATSAPP", WHATSAPP, (112, 224, 168)),
        ("GMAIL", EMAIL, GOLD),
        ("WEBSITE", SITE, (158, 214, 245)),
    ]
    ry = box_top + 34
    lf = font(20, True)
    vf = font(31, True)
    for i, (label, val, accent) in enumerate(rows):
        d.text((SAFE_X1 + 66, ry), label, font=lf, fill=(*accent, 245))
        d.text((SAFE_X1 + 66, ry + 26), val, font=vf, fill=WHITE)
        if i < len(rows) - 1:
            d.line([(SAFE_X1 + 66, ry + 78), (SAFE_X2 - 66, ry + 78)],
                   fill=(255, 255, 255, 28), width=1)
        ry += 94

    # Reminder pointing to clickable description link (Shorts text isn't clickable)
    d.text((SAFE_X1 + 4, 1170), "Clickable links in description ↓", font=font(24, False), fill=(*GOLD, 235))
    return img


def gradient_background_png(out_path: Path, seed_idx: int):
    """Subtle dark slate/teal fallback gradient when stock B-roll is unavailable."""
    img = Image.new("RGB", (W, H), DARK_BG)
    d = ImageDraw.Draw(img)
    c1 = (11, 22, 30) if seed_idx % 2 == 0 else (14, 28, 34)
    c2 = (14, 58, 60) if seed_idx % 2 == 0 else (18, 48, 62)
    for y in range(H):
        t = y / H
        col = tuple(int(c1[i] + (c2[i] - c1[i]) * (0.1 + 0.8 * t)) for i in range(3))
        d.line([(0, y), (W, y)], fill=col)
    img.save(out_path, "PNG", optimize=True)


def _download_mp4(url: str, out_mp4: Path, label: str) -> bool:
    try:
        dl = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(dl, timeout=45) as r, out_mp4.open("wb") as fh:
            shutil.copyfileobj(r, fh)
        ok = out_mp4.exists() and out_mp4.stat().st_size > 100_000
        if ok:
            print(f"{label} b-roll ready: {out_mp4.stat().st_size} bytes")
        return ok
    except Exception as exc:  # noqa: BLE001
        print(f"{label} download skipped: {exc}", file=sys.stderr)
        return False


def fetch_pixabay_broll(query: str, out_mp4: Path, day: str) -> bool:
    api_key = os.environ.get("PIXABAY_API_KEY", "").strip()
    if not api_key:
        return False
    url = (
        "https://pixabay.com/api/videos/?"
        + urllib.parse.urlencode({
            "key": api_key,
            "q": query,
            "video_type": "film",
            "safesearch": "true",
            "per_page": 10,
        })
    )
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"pixabay lookup skipped: {exc}", file=sys.stderr)
        return False

    hits = payload.get("hits") or []
    if not hits:
        return False

    def best_stream(hit: dict) -> dict | None:
        vids = hit.get("videos") or {}
        for tier in ("large", "medium", "small"):
            info = vids.get(tier) or {}
            if info.get("url"):
                return info
        return None

    with_streams = [(h, best_stream(h)) for h in hits]
    with_streams = [(h, s) for h, s in with_streams if s]
    if not with_streams:
        return False

    portrait = [(h, s) for h, s in with_streams if (s.get("height") or 0) >= (s.get("width") or 1)]
    pool = portrait or with_streams
    _, chosen = pool[variant_index(day) % len(pool)]
    return _download_mp4(chosen["url"], out_mp4, f"pixabay({query})")


def fetch_pexels_broll(query: str, out_mp4: Path, day: str) -> bool:
    api_key = os.environ.get("PEXELS_API_KEY", "").strip()
    if not api_key:
        return False
    url = (
        "https://api.pexels.com/videos/search?"
        + urllib.parse.urlencode({"query": query, "orientation": "portrait", "size": "medium", "per_page": 6})
    )
    req = urllib.request.Request(url, headers={"Authorization": api_key, "User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"pexels lookup skipped: {exc}", file=sys.stderr)
        return False

    videos = payload.get("videos") or []
    if not videos:
        return False

    chosen = videos[variant_index(day) % len(videos)]
    files = chosen.get("video_files") or []
    portrait = [
        f for f in files
        if f.get("file_type") == "video/mp4" and (f.get("height") or 0) >= (f.get("width") or 1)
        and 720 <= (f.get("width") or 0) <= 1440
    ]
    candidates = sorted(portrait or [f for f in files if f.get("file_type") == "video/mp4"],
                        key=lambda f: abs((f.get("width") or 1080) - 1080))
    if not candidates or not candidates[0].get("link"):
        return False

    return _download_mp4(candidates[0]["link"], out_mp4, f"pexels({query})")


def fetch_broll(query: str, out_mp4: Path, day: str) -> str | None:
    if fetch_pixabay_broll(query, out_mp4, day):
        return "pixabay"
    if fetch_pexels_broll(query, out_mp4, day):
        return "pexels"
    return None


def variant_index(day: str) -> int:
    return int(hashlib.sha1(day.encode("utf-8")).hexdigest(), 16)


def synth_voice(text: str, out_path: Path) -> bool:
    if not shutil.which("edge-tts"):
        return False
    try:
        import asyncio
        import edge_tts

        async def run():
            tts = edge_tts.Communicate(text, "en-IN-PrabhatNeural", rate="+6%")
            await tts.save(str(out_path))

        asyncio.run(run())
        return out_path.exists() and out_path.stat().st_size > 2000
    except Exception as exc:  # noqa: BLE001
        print(f"voice skipped: {exc}", file=sys.stderr)
        return False


def render_video(
    overlay_paths: list[Path],
    out_path: Path,
    audio: Path | None,
    broll_mp4: Path | None,
    fallback_bg_png: Path,
    durations: tuple[float, float, float] = (4.0, 6.0, 5.0),
):
    """Composites Hook (4s) -> Proof (6s) -> CTA (5s) inside universal safe zone over B-roll."""
    d1, d2, d3 = durations
    total_dur = d1 + d2 + d3
    t1 = d1
    t2 = d1 + d2

    cmd = ["ffmpeg", "-y", "-loglevel", "error"]
    if broll_mp4 and broll_mp4.exists():
        cmd += ["-stream_loop", "-1", "-t", str(total_dur), "-i", str(broll_mp4)]
    else:
        cmd += ["-loop", "1", "-t", str(total_dur), "-i", str(fallback_bg_png)]

    for ov in overlay_paths:
        cmd += ["-loop", "1", "-t", str(total_dur), "-i", str(ov)]

    audio_idx = None
    if audio and audio.exists():
        cmd += ["-i", str(audio)]
        audio_idx = 1 + len(overlay_paths)

    # Progress bar sits subtly along the top edge of the safe zone (never blocked by bottom app UI)
    fc = (
        f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,"
        f"crop={W}:{H},setsar=1,eq=brightness=-0.10:saturation=0.88,format=rgba[bg];"
        f"[bg][1:v]overlay=0:0:enable='between(t,0,{t1})'[v1];"
        f"[v1][2:v]overlay=0:0:enable='between(t,{t1},{t2})'[v2];"
        f"[v2][3:v]overlay=0:0:enable='gte(t,{t2})'[v3];"
        f"[v3]drawbox=x={SAFE_X1}:y={SAFE_Y1 - 16}:w='{SAFE_W}*min(t/{total_dur},1)':h=5:color=#D4A24C:t=fill,"
        f"format=yuv420p[vout]"
    )
    cmd += [
        "-filter_complex", fc,
        "-map", "[vout]",
        "-r", "30",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
        "-t", str(total_dur),
        "-movflags", "+faststart",
    ]
    if audio_idx is not None:
        cmd += ["-map", f"{audio_idx}:a", "-c:a", "aac", "-b:a", "96k"]
    cmd += [str(out_path)]
    subprocess.run(cmd, check=True)


def extract_thumbnail(video_path: Path, thumb_path: Path, at_sec: float = 5.0) -> bool:
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-ss", str(at_sec),
             "-i", str(video_path), "-frames:v", "1", "-q:v", "3", str(thumb_path)],
            check=True,
        )
        return thumb_path.exists() and thumb_path.stat().st_size > 5000
    except Exception as exc:  # noqa: BLE001
        print(f"thumbnail skipped: {exc}", file=sys.stderr)
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="YYYY-MM-DD, default today in IST")
    ap.add_argument("--root", default=".", help="repo root")
    ap.add_argument("--seconds-per-card", type=float, default=5.0)
    ap.add_argument("--no-voice", action="store_true")
    ap.add_argument("--no-broll", action="store_true")
    ap.add_argument("--no-pexels", action="store_true", help="alias for --no-broll")
    ap.add_argument("--pool", type=int, default=0,
                    help="render N rotating brand Shorts (pool-N.mp4) plus social/videos.json")
    args = ap.parse_args()

    root = Path(args.root).resolve()
    skip_broll = args.no_broll or args.no_pexels
    durations = (4.0, 6.0, 5.0)

    if args.pool:
        return build_pool(root, args.pool, durations, args.no_voice, skip_broll)

    day = args.date or datetime.now(IST).date().isoformat()
    media_dir = root / "social" / "media"
    media_dir.mkdir(parents=True, exist_ok=True)

    idx = variant_index(day) % len(PROOF)
    kicker, hook, title, body, broll_query = PROOF[idx]
    overlays = [
        card_overlay_hook(kicker, hook),
        card_overlay_proof(title, body),
        card_overlay_cta(),
    ]

    with tempfile.TemporaryDirectory() as tmp:
        tmpdir = Path(tmp)
        ov_paths = []
        for i, card in enumerate(overlays, start=1):
            p = tmpdir / f"overlay{i}.png"
            card.save(p, "PNG")
            ov_paths.append(p)

        bg_png = tmpdir / "fallback_bg.png"
        gradient_background_png(bg_png, idx)

        broll_mp4 = None
        broll_provider = None
        if not skip_broll:
            candidate = tmpdir / "broll.mp4"
            broll_provider = fetch_broll(broll_query, candidate, day)
            if broll_provider:
                broll_mp4 = candidate

        audio = None
        if not args.no_voice:
            audio = tmpdir / "voice.mp3"
            script = (
                f"{hook} {title} {body} "
                f"Message us on WhatsApp or Gmail for a free live demo. Links are in the description."
            )
            if not synth_voice(script, audio):
                audio = None

        video = media_dir / f"short-{day}.mp4"
        render_video(ov_paths, video, audio, broll_mp4, bg_png, durations=durations)

    size = video.stat().st_size
    if size < 20000:
        raise SystemExit(f"render produced only {size} bytes, refusing to publish")

    thumb = media_dir / f"short-{day}-thumb.jpg"
    has_thumb = extract_thumbnail(video, thumb, at_sec=durations[0] + 1.0)

    out = root / "social" / "daily.json"
    # Keep Apps Script owned caption fields intact.
    previous = {}
    if out.exists():
        try:
            previous = json.loads(out.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            previous = {}

    source_tag = (
        f"github-actions/{broll_provider}+pillow+ffmpeg"
        if broll_provider
        else "github-actions/pillow+ffmpeg"
    )

    wa_digits = "".join(ch for ch in WHATSAPP if ch.isdigit())
    manifest = {}
    for key in ("title", "description", "tags"):
        if key in previous:
            manifest[key] = previous[key]
    manifest.update({
        "date": day,
        "video_url": f"https://gahonsh-blip.github.io/social/media/{video.name}",
        "duration_seconds": round(sum(durations), 1),
        "bytes": size,
        "source": source_tag,
        "headline": title,
        "hook": hook,
        "broll_query": broll_query if broll_provider else None,
        "contact": {
            "website": f"https://{SITE}",
            "whatsapp": WHATSAPP,
            "whatsapp_url": f"https://wa.me/{wa_digits}",
            "email": EMAIL,
        },
        "updated": datetime.now(IST).isoformat(timespec="seconds"),
    })
    if has_thumb:
        manifest["thumbnail_url"] = f"https://gahonsh-blip.github.io/social/media/{thumb.name}"

    out.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({
        "ok": True,
        "video": str(video),
        "bytes": size,
        "broll_provider": broll_provider,
        "thumbnail": str(thumb) if has_thumb else None,
        "manifest": str(out),
    }))
    return 0


def build_pool(root: Path, count: int, durations: tuple[float, float, float], no_voice: bool, skip_broll: bool) -> int:
    media_dir = root / "social" / "media"
    media_dir.mkdir(parents=True, exist_ok=True)
    entries = []
    count = max(1, min(count, len(PROOF)))

    for i in range(count):
        kicker, hook, title, body, broll_query = PROOF[i]
        overlays = [
            card_overlay_hook(kicker, hook),
            card_overlay_proof(title, body),
            card_overlay_cta(),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            ov_paths = []
            for j, card in enumerate(overlays, start=1):
                fp = tmpdir / f"overlay{j}.png"
                card.save(fp, "PNG")
                ov_paths.append(fp)
            bg_png = tmpdir / "fallback_bg.png"
            gradient_background_png(bg_png, i)
            broll_mp4 = None
            if not skip_broll:
                candidate = tmpdir / "broll.mp4"
                if fetch_broll(broll_query, candidate, f"pool-{i + 1}"):
                    broll_mp4 = candidate
            audio = None
            if not no_voice:
                audio = tmpdir / "voice.mp3"
                script = (
                    f"{hook} {title} {body} "
                    f"Message us on WhatsApp or Gmail for a free live demo. Links are in the description."
                )
                if not synth_voice(script, audio):
                    audio = None
            video = media_dir / f"pool-{i + 1}.mp4"
            render_video(ov_paths, video, audio, broll_mp4, bg_png, durations=durations)
        entries.append({
            "id": i + 1,
            "video_url": f"https://gahonsh-blip.github.io/social/media/{video.name}",
            "headline": title,
            "bytes": video.stat().st_size,
        })
        print(f"pool-{i + 1}.mp4  {video.stat().st_size} bytes  {title}")

    index = root / "social" / "videos.json"
    index.write_text(json.dumps({
        "count": len(entries),
        "duration_seconds": round(sum(durations), 1),
        "videos": entries,
        "updated": datetime.now(IST).isoformat(timespec="seconds"),
    }, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"ok": True, "pool": len(entries), "index": str(index)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
