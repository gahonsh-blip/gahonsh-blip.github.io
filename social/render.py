#!/usr/bin/env python3
"""GAHONSH daily Short renderer v2.1 - Pixabay B-roll + Glassmorphism Captions + edge-tts + ffmpeg.

100% free & automated inside GitHub Actions (.github/workflows/daily-video.yml).
Produces every morning at 08:00 IST:
    social/media/short-YYYY-MM-DD.mp4        15s vertical Short, 1080x1920, H.264
    social/media/short-YYYY-MM-DD-thumb.jpg  auto-extracted thumbnail frame
    social/daily.json                        manifest preserving Apps Script caption fields

Optional free env vars (checked in order):
    PIXABAY_API_KEY  Instant free API key from https://pixabay.com/api/docs
                     (100 req/60s, commercial use OK under Pixabay Content License).
    PEXELS_API_KEY   Optional secondary fallback if Pexels API key issuance reopens.
    (When neither key is set or reachable, falls back cleanly to branded gradient cards.)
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

BRAND = "GAHONSH"
SITE = "gahonsh-blip.github.io"
TAGLINE = "Websites · Web apps · APIs · Dashboards"

TEAL = (18, 119, 106)
AMBER = (201, 146, 46)
NAVY = (15, 32, 43)
DARK_BG = (11, 24, 33)
WHITE = (255, 255, 255)
MUTED = (210, 224, 222)

# Evergreen rotating proof lines + matching stock video B-roll search query.
PROOF = [
    ("Fixed price. Fixed date.", "Written scope before we start, so the invoice never surprises you.", "business contract laptop"),
    ("You own everything.", "Repo, hosting, database and domain stay in your name at handover.", "coding laptop developer"),
    ("Shipped in days, not months.", "A landing page goes live in 3 days. A web app in 2 to 4 weeks.", "typing laptop office"),
    ("Built to survive real use.", "Mobile first, tested on a weak connection before handover.", "smartphone app scrolling"),
    ("One developer, direct answers.", "You talk to the person writing the code, not an account manager.", "developer working desk"),
    ("Seven days of bug support.", "Anything we broke, we fix free. In writing, every project.", "computer code screen"),
    ("Dashboards that reconcile.", "Every number traceable to a row you can open.", "data analytics chart"),
    ("Working across time zones.", "Americas, UK, Gulf, Singapore, Australia. Written updates daily.", "modern city night"),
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

USER_AGENT = "Mozilla/5.0 (compatible; GAHONSH-Short-Renderer/2.1)"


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


def draw_lines(draw, lines, fnt, x, y, max_w, fill, spacing=1.24, centre=False):
    step = int(fnt.size * spacing)
    for line in lines:
        if centre:
            w = draw.textlength(line, font=fnt)
            draw.text((x + (max_w - w) / 2, y), line, font=fnt, fill=fill)
        else:
            draw.text((x, y), line, font=fnt, fill=fill)
        y += step
    return y


def draw_pill(draw, x, y, text, fnt, bg_rgba, fg_rgba, pad_x=28, pad_y=14, radius=22):
    tw = draw.textlength(text, font=fnt)
    th = int(fnt.size * 1.15)
    box = [x, y, x + tw + pad_x * 2, y + th + pad_y * 2]
    draw.rounded_rectangle(box, radius=radius, fill=bg_rgba)
    draw.text((x + pad_x, y + pad_y - 2), text, font=fnt, fill=fg_rgba)
    return box[2] - box[0], box[3] - box[1]


def overlay_header_footer(img: Image.Image, step_label: str, caption_text: str):
    d = ImageDraw.Draw(img, "RGBA")
    # Top brand badge
    draw_pill(d, 72, 110, f"{BRAND}  ·  {step_label}", font(30, True),
              (15, 32, 43, 210), WHITE, pad_x=26, pad_y=12, radius=30)
    # Highlighted Reels-style bottom caption pill
    cap_font = font(38, True)
    cap_lines = wrap(d, caption_text, cap_font, W - 200)[:2]
    if cap_lines:
        line_h = int(cap_font.size * 1.3)
        box_h = len(cap_lines) * line_h + 36
        box_y = H - 300 - box_h
        d.rounded_rectangle([72, box_y, W - 72, box_y + box_h], radius=24,
                            fill=(15, 32, 43, 220), outline=(*AMBER, 230), width=3)
        cy = box_y + 18
        for line in cap_lines:
            lw = d.textlength(line, font=cap_font)
            d.text(((W - lw) / 2, cy), line, font=cap_font, fill=(255, 240, 195, 255))
            cy += line_h
    # Footer URL
    site_f = font(36, True)
    sw = d.textlength(SITE, font=site_f)
    d.text(((W - sw) / 2, H - 150), SITE, font=site_f, fill=(255, 255, 255, 235))


def card_overlay_intro() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    d.rounded_rectangle([64, 500, W - 64, 1140], radius=36,
                        fill=(11, 24, 33, 185), outline=(255, 255, 255, 55), width=2)
    draw_lines(d, wrap(d, "Software that your business can actually run on.", font(78, True), W - 200),
               font(78, True), 100, 560, W - 200, WHITE, spacing=1.2)
    d.rectangle([100, 910, 260, 922], fill=(*AMBER, 255))
    draw_lines(d, wrap(d, TAGLINE, font(38, False), W - 200),
               font(38, False), 100, 960, W - 200, MUTED, spacing=1.3)
    overlay_header_footer(img, "SINCE 2021", "Websites, web apps & automation built to last.")
    return img


def card_overlay_proof(title: str, body: str) -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    d.rounded_rectangle([64, 500, W - 64, 1190], radius=36,
                        fill=(11, 24, 33, 195), outline=(*AMBER, 160), width=3)
    d.rectangle([100, 558, 220, 570], fill=(*AMBER, 255))
    ty = draw_lines(d, wrap(d, title, font(86, True), W - 200),
                    font(86, True), 100, 610, W - 200, WHITE, spacing=1.18)
    draw_lines(d, wrap(d, body, font(44, False), W - 200),
               font(44, False), 100, max(ty + 30, 880), W - 200, MUTED, spacing=1.3)
    overlay_header_footer(img, "WHY GAHONSH", title)
    return img


def card_overlay_cta() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    d.rounded_rectangle([64, 500, W - 64, 1160], radius=36,
                        fill=(18, 119, 106, 210), outline=(*AMBER, 220), width=3)
    ty = draw_lines(d, wrap(d, "Tell us what you need. We will scope it honestly.", font(72, True), W - 200),
                    font(72, True), 100, 575, W - 200, WHITE, spacing=1.22)
    d.rectangle([100, ty + 28, 260, ty + 40], fill=(*AMBER, 255))
    draw_lines(d, wrap(d, "Fixed price  ·  Fixed date  ·  No surprises", font(38, True), W - 200),
               font(38, True), 100, ty + 78, W - 200, (255, 240, 195, 255))
    overlay_header_footer(img, "START TODAY", f"Free demo & quote -> {SITE}")
    return img


def gradient_background_png(out_path: Path, seed_idx: int):
    """Modern dark teal/navy gradient fallback when stock B-roll is unavailable."""
    img = Image.new("RGB", (W, H), DARK_BG)
    d = ImageDraw.Draw(img)
    c1 = NAVY if seed_idx % 2 == 0 else (16, 40, 46)
    c2 = TEAL if seed_idx % 2 == 0 else (24, 78, 92)
    for y in range(H):
        t = y / H
        col = tuple(int(c1[i] + (c2[i] - c1[i]) * (0.12 + 0.78 * t)) for i in range(3))
        d.line([(0, y), (W, y)], fill=col)
    d.rectangle([0, 0, W, 18], fill=AMBER)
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
    """Downloads a free HD stock video from Pixabay Video API if PIXABAY_API_KEY is set."""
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

    # Prefer portrait clips when available; otherwise ffmpeg cleanly center-crops HD clips to 9:16.
    with_streams = [(h, best_stream(h)) for h in hits]
    with_streams = [(h, s) for h, s in with_streams if s]
    if not with_streams:
        return False

    portrait = [
        (h, s) for h, s in with_streams
        if (s.get("height") or 0) >= (s.get("width") or 1)
    ]
    pool = portrait or with_streams
    _, chosen = pool[variant_index(day) % len(pool)]
    return _download_mp4(chosen["url"], out_mp4, f"pixabay({query})")


def fetch_pexels_broll(query: str, out_mp4: Path, day: str) -> bool:
    """Optional secondary fallback if PEXELS_API_KEY is configured."""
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
    """Tries Pixabay (primary), then Pexels (optional fallback). Returns provider name or None."""
    if fetch_pixabay_broll(query, out_mp4, day):
        return "pixabay"
    if fetch_pexels_broll(query, out_mp4, day):
        return "pexels"
    return None


def variant_index(day: str) -> int:
    """Deterministic across machines and Python runs (hash() is salted)."""
    return int(hashlib.sha1(day.encode("utf-8")).hexdigest(), 16)


def synth_voice(text: str, out_path: Path) -> bool:
    """Free Microsoft neural voice through edge-tts. Silent video if unavailable."""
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
    per_card: float = 5.0,
):
    """Composites 3 transparent RGBA overlays + animated progress bar over B-roll or gradient."""
    total_dur = per_card * len(overlay_paths)
    t1 = per_card
    t2 = per_card * 2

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

    # Scale/crop background to 1080x1920, darken slightly for crisp text readability,
    # overlay each card for its segment, and draw an animated gold progress bar at bottom.
    fc = (
        f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,"
        f"crop={W}:{H},setsar=1,eq=brightness=-0.12:saturation=0.92,format=rgba[bg];"
        f"[bg][1:v]overlay=0:0:enable='between(t,0,{t1})'[v1];"
        f"[v1][2:v]overlay=0:0:enable='between(t,{t1},{t2})'[v2];"
        f"[v2][3:v]overlay=0:0:enable='gte(t,{t2})'[v3];"
        f"[v3]drawbox=x=0:y={H - 14}:w='iw*min(t/{total_dur},1)':h=14:color=#C9922E:t=fill,"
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


def extract_thumbnail(video_path: Path, thumb_path: Path, at_sec: float = 6.0) -> bool:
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

    if args.pool:
        return build_pool(root, args.pool, args.seconds_per_card, args.no_voice, skip_broll)

    day = args.date or datetime.now(IST).date().isoformat()
    media_dir = root / "social" / "media"
    media_dir.mkdir(parents=True, exist_ok=True)

    idx = variant_index(day) % len(PROOF)
    title, body, broll_query = PROOF[idx]
    overlays = [card_overlay_intro(), card_overlay_proof(title, body), card_overlay_cta()]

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
            script = f"{BRAND}. {title} {body} Visit {SITE}."
            if not synth_voice(script, audio):
                audio = None

        video = media_dir / f"short-{day}.mp4"
        render_video(ov_paths, video, audio, broll_mp4, bg_png, per_card=args.seconds_per_card)

    size = video.stat().st_size
    if size < 20000:
        raise SystemExit(f"render produced only {size} bytes, refusing to publish")

    thumb = media_dir / f"short-{day}-thumb.jpg"
    has_thumb = extract_thumbnail(video, thumb, at_sec=args.seconds_per_card + 1.0)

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

    manifest = {}
    for key in ("title", "description", "tags"):
        if key in previous:
            manifest[key] = previous[key]
    manifest.update({
        "date": day,
        "video_url": f"https://gahonsh-blip.github.io/social/media/{video.name}",
        "duration_seconds": round(args.seconds_per_card * len(overlays), 1),
        "bytes": size,
        "source": source_tag,
        "headline": title,
        "broll_query": broll_query if broll_provider else None,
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


def build_pool(root: Path, count: int, seconds_per_card: float, no_voice: bool, skip_broll: bool) -> int:
    media_dir = root / "social" / "media"
    media_dir.mkdir(parents=True, exist_ok=True)
    entries = []
    count = max(1, min(count, len(PROOF)))

    for i in range(count):
        title, body, broll_query = PROOF[i]
        overlays = [card_overlay_intro(), card_overlay_proof(title, body), card_overlay_cta()]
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
                if not synth_voice(f"{BRAND}. {title} {body} Visit {SITE}.", audio):
                    audio = None
            video = media_dir / f"pool-{i + 1}.mp4"
            render_video(ov_paths, video, audio, broll_mp4, bg_png, per_card=seconds_per_card)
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
        "duration_seconds": round(seconds_per_card * 3, 1),
        "videos": entries,
        "updated": datetime.now(IST).isoformat(timespec="seconds"),
    }, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"ok": True, "pool": len(entries), "index": str(index)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
