import asyncio
import math
import os
import re
import subprocess
import sys
import wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageEnhance
import imageio_ffmpeg

BASE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(BASE, "assets")
VO_DIR = os.path.join(BASE, "vo_v2")
OUT_MP4 = os.path.join(BASE, "baari-baari-9x16-ad-v2.mp4")
MASTER_WAV = os.path.join(VO_DIR, "master_audio_v2.wav")
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

W, H = 1080, 1920
FPS = 30
VOICE = "hi-IN-MadhurNeural"

FONT_BOLD_PATH = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_REG_PATH = r"C:\Windows\Fonts\segoeui.ttf"
if not os.path.exists(FONT_BOLD_PATH):
    FONT_BOLD_PATH = r"C:\Windows\Fonts\arialbd.ttf"
if not os.path.exists(FONT_REG_PATH):
    FONT_REG_PATH = r"C:\Windows\Fonts\arial.ttf"

def fnt(size, bold=True):
    return ImageFont.truetype(FONT_BOLD_PATH if bold else FONT_REG_PATH, size)

F_PILL = fnt(28, True)
F_MEGA = fnt(108, True)
F_HERO = fnt(80, True)
F_TITLE = fnt(64, True)
F_SUB = fnt(40, True)
F_BODY = fnt(33, True)
F_SMALL = fnt(27, False)
F_SMALL_B = fnt(28, True)
F_CAP = fnt(44, True)
F_PRICE = fnt(52, True)
F_BADGE = fnt(24, True)
F_TINY = fnt(22, True)

# Fast, punchy, breathless trailer-style Hindi VO (NO sleepy filler!)
SCENES = [
    {
        "id": 1,
        "pill": "STOP LOSING MONEY",
        "pill_color": (225, 29, 72),
        "bg": "hook.jpg",
        "shake": True,
        "cap": ["Customer saw the crowd & left?", "That's YOUR cash walking out!"],
        "vo": "रुकिए! भीड़ देखकर कस्टमर लौट गया? वो सिर्फ कस्टमर नहीं था, आपका सीधा पैसा था!",
    },
    {
        "id": 2,
        "pill": "DAILY CHAOS",
        "pill_color": (225, 29, 72),
        "bg": "warm",
        "shake": True,
        "cap": ["Wait questions, verbal leaves,", "mixed lines & cash mess!"],
        "vo": "भैया कितना टाइम लगेगा? छुट्टी ज़ुबानी! लाइन मिक्स! और शाम को कैश का हिसाब गायब!",
    },
    {
        "id": 3,
        "pill": "BAARI-BAARI",
        "pill_color": (234, 88, 12),
        "bg": "hero_owner.jpg",
        "shake": False,
        "cap": ["Now take command.", "Baari-Baari — your salon on one phone."],
        "vo": "बस! अब राज चलेगा बारी-बारी का! आपका पूरा सैलून, एक ही फ़ोन के कंट्रोल में!",
    },
    {
        "id": 4,
        "pill": "OWNER POWER",
        "pill_color": (28, 25, 23),
        "bg": "cream",
        "shake": False,
        "cap": ["Walk-in, phone & QR — ONE live line.", "Auto password + live TV screen."],
        "vo": "एक टैप, शॉप ओपन! वॉक-इन, फ़ोन, क्यूआर — सब एक लाइव लाइन! कस्टमर जोड़ते ही पासवर्ड तैयार! टीवी पर लाइव नंबर!",
    },
    {
        "id": 5,
        "pill": "2-MIN AUTO-SWAP",
        "pill_color": (225, 29, 72),
        "bg": "warm",
        "shake": True,
        "cap": ["Late customer? Smart alarm fires", "& auto-swaps the line in 2 minutes!"],
        "vo": "कस्टमर लेट? कुर्सी खाली नहीं रहेगी! स्मार्ट अलार्म बजेगा — दो मिनट में जवाब नहीं, तो अगला कस्टमर ऑटोमैटिक आगे!",
    },
    {
        "id": 6,
        "pill": "FULL CONTROL",
        "pill_color": (28, 25, 23),
        "bg": "cream",
        "shake": False,
        "cap": ["Prices, cash approval & earnings.", "Tap any staff name for full report."],
        "vo": "दाम खुद बदलो! कैश एक टैप में अप्रूव! कमाई और कमीशन चार्ट लाइव! कारीगर के नाम पर टैप करो — पूरी रिपोर्ट सामने!",
    },
    {
        "id": 7,
        "pill": "STAFF (KARIGAR)",
        "pill_color": (5, 150, 105),
        "bg": "salon_chair.jpg",
        "shake": False,
        "cap": ["4-digit PIN, huge Start/Finish", "& name-only customer privacy!"],
        "vo": "कारीगर के लिए सुपर सिंपल! चार डिजिट पिन, हाज़िरी और छुट्टी! बड़ा स्टार्ट-फिनिश बटन! फोन नंबर हिडन, सिर्फ नाम दिखता है!",
    },
    {
        "id": 8,
        "pill": "VOICE ALERTS",
        "pill_color": (234, 88, 12),
        "bg": "warm",
        "shake": False,
        "cap": ["QR booking, live wait & Hindi-English", "voice alerts + 2-step ratings."],
        "vo": "कस्टमर क्यूआर स्कैन करे — बिल और टाइम तुरंत! बारी आने पर फोन हिंदी और इंग्लिश दोनों में चिल्लाकर बुलाएगा! फिर प्राइवेट और पब्लिक रेटिंग!",
    },
    {
        "id": 9,
        "pill": "PRIVACY FIRST",
        "pill_color": (5, 150, 105),
        "bg": "warm",
        "shake": False,
        "cap": ["Data never sold or shared.", "Isolated, permission-based & deletable."],
        "vo": "आपका डेटा सिर्फ आपका! किसी को बेचा या शेयर नहीं होता! लोकेशन सिर्फ परमिशन से! अकाउंट डिलीट, डेटा साफ!",
    },
    {
        "id": 10,
        "pill": "7 DAYS FREE DEMO",
        "pill_color": (245, 158, 11),
        "bg": "warm",
        "shake": True,
        "cap": ["Start your 7-day FREE demo NOW!", "WhatsApp or Email only — no calls."],
        "vo": "आज ही सात दिन का फ्री डेमो उठाओ! एक सौ निन्यानवे रुपये महीने से शुरू, बिना हिडन फीस! या हेल्पर इमर्स से फुल सॉफ्टवेयर लो! कॉल नहीं — अभी व्हाट्सऐप या ईमेल करो!",
    },
]

# ==================== STEP 1: FAST DEEP NEURAL HINDI VO ====================
async def gen_vo():
    import edge_tts
    os.makedirs(VO_DIR, exist_ok=True)
    for sc in SCENES:
        raw = os.path.join(VO_DIR, f"raw_{sc['id']:02d}.mp3")
        out = os.path.join(VO_DIR, f"scene_{sc['id']:02d}.mp3")
        # Fast, deep, energetic commercial voice!
        comm = edge_tts.Communicate(sc["vo"], VOICE, rate="+28%", pitch="-4Hz")
        await comm.save(raw)
        # Studio radio broadcast processing: trim silence + punchy bass + presence + heavy compression!
        subprocess.run([
            FFMPEG, "-y", "-i", raw,
            "-af",
            "silenceremove=start_periods=1:start_duration=0.05:start_threshold=-45dB,"
            "areverse,silenceremove=start_periods=1:start_duration=0.05:start_threshold=-45dB,areverse,"
            "equalizer=f=120:width_type=o:width=1.5:g=4.5,"
            "equalizer=f=3200:width_type=o:width=1.8:g=3.5,"
            "acompressor=threshold=-20dB:ratio=4.5:attack=4:release=55:makeup=5,"
            "alimiter=limit=0.95",
            "-b:a", "192k", out
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        print(f"Mastered VO saved: {out}")

def get_audio_duration(path):
    r = subprocess.run([FFMPEG, "-i", path], stderr=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", r.stderr)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 4.0

def decode_mp3_to_pcm(path, sr=44100):
    r = subprocess.run(
        [FFMPEG, "-i", path, "-f", "s16le", "-acodec", "pcm_s16le", "-ac", "1", "-ar", str(sr), "-"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
    )
    return np.frombuffer(r.stdout, dtype=np.int16).astype(np.float32) / 32768.0

def add_sfx_boom(track, pos_sec, sr=44100, gain=0.48):
    n = int(0.55 * sr)
    start = int(pos_sec * sr)
    if start >= len(track):
        return
    n = min(n, len(track) - start)
    t = np.arange(n, dtype=np.float32) / sr
    freq = 155.0 * np.exp(-t * 9.0) + 34.0
    env = np.exp(-t * 5.2)
    boom = np.sin(2 * np.pi * np.cumsum(freq) / sr) * env * gain
    track[start:start + n] += boom

def add_sfx_whoosh(track, pos_sec, sr=44100, gain=0.20, rng=None):
    n = int(0.28 * sr)
    start = max(0, int((pos_sec - 0.14) * sr))
    if start >= len(track):
        return
    n = min(n, len(track) - start)
    t = np.arange(n, dtype=np.float32) / sr
    noise = rng.uniform(-1, 1, n).astype(np.float32)
    # Smooth envelope peaking right at cut
    env = np.sin(np.pi * (t / (n / sr))) ** 2
    # Simple moving-average smooth
    k = 12
    smooth = np.convolve(noise, np.ones(k) / k, mode="same")
    track[start:start + n] += smooth * env * gain

def add_sfx_alarm(track, pos_sec, sr=44100, gain=0.14):
    for j in range(3):
        n = int(0.11 * sr)
        start = int((pos_sec + j * 0.16) * sr)
        if start + n >= len(track):
            return
        t = np.arange(n, dtype=np.float32) / sr
        f = 920.0 if j % 2 == 0 else 690.0
        tone = np.sin(2 * np.pi * f * t) * np.exp(-t * 10.0) * gain
        track[start:start + n] += tone

def build_master_audio(durations, sr=44100):
    total_sec = sum(durations)
    total_samples = int(math.ceil(total_sec * sr))
    vo_track = np.zeros(total_samples, dtype=np.float32)
    sfx_track = np.zeros(total_samples, dtype=np.float32)
    rng = np.random.default_rng(7)

    scene_starts = []
    cursor = 0.0
    for sc, dur in zip(SCENES, durations):
        scene_starts.append(cursor)
        mp3 = os.path.join(VO_DIR, f"scene_{sc['id']:02d}.mp3")
        pcm = decode_mp3_to_pcm(mp3, sr)
        start = int((cursor + 0.08) * sr)
        end = min(total_samples, start + len(pcm))
        vo_track[start:end] += pcm[: end - start]
        if cursor > 0.1:
            add_sfx_whoosh(sfx_track, cursor, sr, 0.22, rng)
        add_sfx_boom(sfx_track, cursor, sr, 0.42 if sc["id"] in (1, 3, 5, 10) else 0.24)
        if sc["id"] == 5:
            add_sfx_alarm(sfx_track, cursor + 0.3, sr, 0.16)
        cursor += dur

    # High-energy 132 BPM modern Indian ad groove!
    t = np.arange(total_samples, dtype=np.float32) / sr
    bpm = 132.0
    beat_dur = 60.0 / bpm
    beat_phase = (t % beat_dur) / beat_dur
    beat_idx = np.floor(t / beat_dur).astype(np.int32)

    # Heavy punch kick on every beat
    kick_env = np.exp(-beat_phase * 15.0)
    kick_freq = 46.0 + 130.0 * np.exp(-beat_phase * 28.0)
    kick = np.sin(2 * np.pi * np.cumsum(kick_freq) / sr) * kick_env * 0.30

    # Snare crack on beats 2 & 4
    noise = rng.uniform(-1, 1, total_samples).astype(np.float32)
    snare_mask = ((beat_idx % 2) == 1).astype(np.float32)
    snare = noise * np.exp(-beat_phase * 22.0) * snare_mask * 0.13

    # Driving 16th hi-hat energy
    hat_phase = (t % (beat_dur * 0.5)) / (beat_dur * 0.5)
    hat = noise * np.exp(-hat_phase * 34.0) * 0.055

    # Aggressive rhythmic bass pulse
    roots = np.array([110.0, 110.0, 87.31, 98.0], dtype=np.float32)
    rf = roots[(beat_idx // 4) % 4]
    bass_wave = np.tanh(np.sin(2 * np.pi * rf * t) * 2.2)
    bass = bass_wave * np.exp(-beat_phase * 5.2) * 0.13

    # Sharp hype synth stab on off-beats
    stab_notes = np.array([440.0, 523.25, 440.0, 659.25], dtype=np.float32)
    sn = stab_notes[(beat_idx // 2) % 4]
    stab_env = np.exp(-hat_phase * 16.0) * (hat_phase < 0.45)
    stab = np.sin(2 * np.pi * sn * t) * stab_env * 0.042

    music = kick + snare + hat + bass + stab
    # Duck music dynamically when VO is speaking (true commercial mix!)
    vo_env = np.convolve(np.abs(vo_track), np.ones(int(0.08 * sr)) / int(0.08 * sr), mode="same")
    duck = np.clip(1.0 - vo_env * 2.6, 0.30, 1.0)
    music *= duck

    fade_out = np.clip((total_sec - t) / 1.0, 0.0, 1.0)
    music *= fade_out

    mix = vo_track * 1.32 + music * 0.52 + sfx_track * 0.72
    mix = np.tanh(mix * 1.15) * 0.94  # Warm punchy broadcast limiter!

    stereo = np.stack([mix, mix], axis=1)
    pcm16 = (np.clip(stereo, -1, 1) * 32767.0).astype(np.int16)
    with wave.open(MASTER_WAV, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())
    print(f"Master v2 audio written: {MASTER_WAV} ({total_sec:.2f}s)")

# ==================== STEP 2: KINETIC VISUAL ENGINE ====================
def ease_out_back(x):
    x = max(0.0, min(1.0, x))
    c1 = 1.70158
    c3 = c1 + 1
    return 1 + c3 * pow(x - 1, 3) + c1 * pow(x - 1, 2)

def load_cover_img(filename):
    path = os.path.join(ASSETS, filename)
    im = Image.open(path).convert("RGB")
    im = ImageEnhance.Contrast(im).enhance(1.16)
    im = ImageEnhance.Color(im).enhance(1.12)
    ratio = max(W / im.width, H / im.height)
    nw, nh = int(im.width * ratio * 1.18), int(im.height * ratio * 1.18)
    return im.resize((nw, nh), Image.Resampling.LANCZOS)

def ken_burns_punch(big_im, prog, sec_in_scene, do_shake=False):
    # Aggressive initial zoom-slam settling into fast smooth push-in
    slam = 0.09 * math.exp(-sec_in_scene * 6.5)
    push = 0.11 * prog
    scale = max(0.75, 1.0 - slam - push)
    cw = int(W + (big_im.width - W) * scale)
    ch = int(H + (big_im.height - H) * scale)
    dx = int(14 * math.sin(sec_in_scene * 55) * math.exp(-sec_in_scene * 7)) if do_shake else 0
    dy = int(10 * math.cos(sec_in_scene * 48) * math.exp(-sec_in_scene * 7)) if do_shake else 0
    x0 = max(0, min(big_im.width - cw, (big_im.width - cw) // 2 + dx))
    y0 = max(0, min(big_im.height - ch, int((big_im.height - ch) * (0.35 + 0.25 * prog)) + dy))
    return big_im.crop((x0, y0, x0 + cw, y0 + ch)).resize((W, H), Image.Resampling.BILINEAR)

def make_warm_bg():
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None]
    x = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    r = 22 + 65 * (y * 0.7 + (1 - x) * 0.3)
    g = 16 + 10 * (1 - y)
    b = 14 + 8 * (1 - x)
    g1 = np.exp(-(((x - 0.85) ** 2) / 0.12 + ((y - 0.14) ** 2) / 0.08))
    r = r + g1 * 155
    g = g + g1 * 45
    b = b + g1 * 8
    g2 = np.exp(-(((x - 0.15) ** 2) / 0.16 + ((y - 0.82) ** 2) / 0.10))
    r = r + g2 * 12
    g = g + g2 * 82
    b = b + g2 * 70
    return Image.fromarray(np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8), "RGB")

def make_cream_bg():
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None]
    x = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    r = np.full((H, W), 252.0, dtype=np.float32)
    g = np.full((H, W), 246.0, dtype=np.float32)
    b = np.full((H, W), 238.0, dtype=np.float32)
    glow = np.exp(-(((x - 0.85) ** 2) / 0.18 + ((y - 0.1) ** 2) / 0.1))
    g = g - glow * 26
    b = b - glow * 52
    return Image.fromarray(np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8), "RGB")

def add_scrim(im):
    arr = np.array(im, dtype=np.float32)
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None, None]
    alpha = np.clip(0.46 * np.exp(-y * 4.5) + 0.16 + 0.72 * (y ** 1.7), 0, 0.92)
    arr = arr * (1 - alpha) + np.array([12, 9, 8], dtype=np.float32) * alpha
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")

def rrect(draw, box, rad, fill=None, outline=None, width=2):
    draw.rounded_rectangle(box, radius=rad, fill=fill, outline=outline, width=width)

def draw_pill(draw, x, y, text, bg, fg=(255, 255, 255), font=F_PILL, px=28, py=13):
    bb = draw.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    rrect(draw, (x, y, x + tw + px * 2, y + th + py * 2), 999, fill=bg)
    draw.text((x + px, y + py - bb[1]), text, font=font, fill=fg)

def draw_badge_right(draw, rx, y, text, bg, fg, font=F_BADGE):
    bb = draw.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    w = tw + 28
    rrect(draw, (rx - w, y, rx, y + th + 16), 999, fill=bg)
    draw.text((rx - w + 14, y + 8 - bb[1]), text, font=font, fill=fg)

def draw_centered_text(draw, cy, text, font, fill):
    bb = draw.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    draw.text(((W - tw) // 2, cy - th // 2 - bb[1]), text, font=font, fill=fill)

def draw_centered_in(draw, x1, x2, cy, text, font, fill):
    bb = draw.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    draw.text(((x1 + x2 - tw) // 2, cy - th // 2 - bb[1]), text, font=font, fill=fill)

def draw_phone_shell(draw, top, bottom, dy=0):
    x1, x2 = 82, W - 82
    top += dy
    bottom += dy
    rrect(draw, (x1 + 12, top + 18, x2 + 12, bottom + 18), 46, fill=(0, 0, 0, 115))
    rrect(draw, (x1, top, x2, bottom), 46, fill=(255, 255, 255), outline=(28, 25, 23), width=11)
    return x1 + 36, top + 36, x2 - 36, bottom - 36

def draw_chrome(draw, sc_idx, sc_prog, sc):
    gap = 8
    total_w = W - 80
    seg_w = (total_w - gap * (len(SCENES) - 1)) / len(SCENES)
    for i in range(len(SCENES)):
        sx = 40 + i * (seg_w + gap)
        rrect(draw, (sx, 48, sx + seg_w, 58), 5, fill=(255, 255, 255, 85))
        if i < sc_idx:
            rrect(draw, (sx, 48, sx + seg_w, 58), 5, fill=(251, 146, 60))
        elif i == sc_idx:
            rrect(draw, (sx, 48, sx + max(8, seg_w * sc_prog), 58), 5, fill=(251, 146, 60))

    fg = (28, 25, 23) if sc["pill_color"] == (245, 158, 11) else (255, 255, 255)
    draw_pill(draw, 54, 88, sc["pill"], sc["pill_color"], fg)
    rrect(draw, (W - 262, 88, W - 54, 140), 999, fill=(28, 25, 23, 225))
    draw.text((W - 230, 100), "Baari-Baari", font=F_SMALL_B, fill=(255, 255, 255))

    # Punchy large English captions inside safe margin
    cap_top = H - 320
    cap_bot = H - 138
    rrect(draw, (48, cap_top, W - 48, cap_bot), 30, fill=(10, 8, 7, 235), outline=(251, 146, 60, 110), width=3)
    draw_centered_text(draw, cap_top + 60, sc["cap"][0], F_CAP, (255, 255, 255))
    draw_centered_text(draw, cap_top + 120, sc["cap"][1], F_CAP, (253, 186, 116))
    draw_centered_text(draw, H - 94, "Features vary by plan  ·  Baari-Baari", F_TINY, (220, 215, 210))

def render_frame(sc_idx, prog, sec, bg_cache, warm_bg, cream_bg):
    sc = SCENES[sc_idx]
    sid = sc["id"]
    if sc["bg"] == "warm":
        im = warm_bg.copy()
    elif sc["bg"] == "cream":
        im = cream_bg.copy()
    else:
        im = add_scrim(ken_burns_punch(bg_cache[sc["bg"]], prog, sec, sc["shake"]))

    draw = ImageDraw.Draw(im, "RGBA")
    pop_y = int((1.0 - ease_out_back(min(1.0, sec / 0.38))) * 150)

    if sid == 1:
        draw.text((64, 1110 + pop_y), "STOP!", font=F_MEGA, fill=(244, 63, 94))
        draw.text((64, 1245 + pop_y), "Bheed Dekh Kar", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 1340 + pop_y), "Customer Laut Gaya?", font=F_HERO, fill=(251, 146, 60))
        draw.text((68, 1455 + pop_y), "Seedha CASH walk-out ho gaya!", font=F_SUB, fill=(255, 255, 255))

    elif sid == 2:
        draw.text((64, 200), "HAR DIN", font=F_MEGA, fill=(244, 63, 94))
        draw.text((64, 325), "WAHI 4 PROBLEMS", font=F_TITLE, fill=(255, 255, 255))
        cards = [
            ("01", "\"Kitna time", "lagega?\"", (225, 29, 72)),
            ("02", "Walk-in & phone", "line mix", (245, 158, 11)),
            ("03", "Staff chhutti", "zubaani", (14, 165, 233)),
            ("04", "Shaam ko cash", "hisaab gayab", (234, 88, 12)),
        ]
        for i, (num, l1, l2, col) in enumerate(cards):
            appear = ease_out_back(max(0.0, min(1.0, (sec - i * 0.25) / 0.35)))
            dy = int((1.0 - appear) * 110)
            cx = 64 + (i % 2) * 490
            cy = 480 + (i // 2) * 440 + dy
            rrect(draw, (cx, cy, cx + 462, cy + 390), 34, fill=(255, 255, 255, 30), outline=col, width=4)
            rrect(draw, (cx + 30, cy + 34, cx + 114, cy + 102), 18, fill=col)
            draw.text((cx + 50, cy + 48), num, font=F_SUB, fill=(255, 255, 255))
            draw.text((cx + 30, cy + 170), l1, font=fnt(44, True), fill=(255, 255, 255))
            draw.text((cx + 30, cy + 230), l2, font=fnt(44, True), fill=(253, 186, 116))

    elif sid == 3:
        draw.text((64, 1120 + pop_y), "BAS!", font=F_MEGA, fill=(251, 146, 60))
        draw.text((64, 1255 + pop_y), "Ab Raj Chalega", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 1348 + pop_y), "Baari-Baari Ka!", font=F_HERO, fill=(251, 146, 60))
        draw_pill(draw, 64, 1470, "Shop Open", (5, 150, 105), (255, 255, 255), F_SMALL_B)
        draw_pill(draw, 290, 1470, "Live Queue", (234, 88, 12), (255, 255, 255), F_SMALL_B)
        draw_pill(draw, 520, 1470, "HI + EN", (28, 25, 23), (255, 255, 255), F_SMALL_B)

    elif sid == 4:
        draw.text((64, 195), "WALK-IN · PHONE · QR", font=fnt(56, True), fill=(28, 25, 23))
        draw.text((64, 270), "EK HI LIVE LINE!", font=F_TITLE, fill=(194, 65, 12))
        px1, py1, px2, py2 = draw_phone_shell(draw, 405, 1500, pop_y)
        draw.text((px1, py1 + 10), "Live Queue Dashboard", font=fnt(38, True), fill=(28, 25, 23))
        draw_badge_right(draw, px2, py1 + 12, "SHOP OPEN", (209, 250, 229), (6, 95, 70))
        rows = [
            ("#4 Token", "Haircut · Walk-in", "IN CHAIR", (209, 250, 229), (6, 95, 70)),
            ("#5 Token", "Auto Password Ready", "WHATSAPP", (255, 237, 213), (154, 52, 18)),
            ("#6 Token", "Mirror QR Scan", "WAITING", (245, 245, 244), (68, 64, 60)),
        ]
        y = py1 + 115
        for tok, desc, btxt, bbg, bfg in rows:
            rrect(draw, (px1, y, px2, y + 148), 24, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
            draw.text((px1 + 26, y + 26), tok, font=fnt(38, True), fill=(28, 25, 23))
            draw.text((px1 + 26, y + 82), desc, font=F_SMALL, fill=(87, 83, 78))
            draw_badge_right(draw, px2 - 22, y + 50, btxt, bbg, bfg)
            y += 176
        rrect(draw, (px1, y + 20, px2, y + 245), 26, fill=(28, 25, 23))
        draw.text((px1 + 30, y + 48), "LIVE TV WAITING SCREEN", font=F_BADGE, fill=(251, 146, 60))
        draw.text((px1 + 30, y + 100), "Now Serving: #4", font=fnt(40, True), fill=(110, 231, 183))
        draw.text((px1 + 30, y + 162), "Next Up: #5   ·   Waiting: #6", font=F_BODY, fill=(245, 240, 235))
        rrect(draw, (px1, y + 275, px2, y + 365), 20, fill=(255, 247, 237), outline=(254, 215, 170), width=2)
        draw.text((px1 + 26, y + 302), "Salon URL + Printable Mirror QR Poster", font=F_SMALL_B, fill=(154, 52, 18))

    elif sid == 5:
        draw.text((64, 195), "LATE CUSTOMER?", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 288), "2-MIN AUTO-SWAP!", font=F_HERO, fill=(244, 63, 94))
        px1, py1, px2, py2 = draw_phone_shell(draw, 440, 1470, pop_y)
        rem = max(0, 120 - int(prog * 112))
        pulse = int(8 + 9 * abs(math.sin(sec * 8)))
        rrect(draw, (px1 - pulse, py1 - pulse, px2 + pulse, py1 + 210 + pulse), 30, fill=(255, 241, 242), outline=(225, 29, 72), width=6)
        draw.text((px1 + 24, py1 + 28), "ALARM: Smart Swap!", font=fnt(38, True), fill=(159, 18, 57))
        draw_badge_right(draw, px2 - 20, py1 + 30, f"AUTO {rem//60:02d}:{rem%60:02d}", (225, 29, 72), (255, 255, 255))
        draw.text((px1 + 24, py1 + 102), "#5 customer is late / far away.", font=F_BODY, fill=(28, 25, 23))
        draw.text((px1 + 24, py1 + 148), "Call #6 customer next?", font=F_BODY, fill=(194, 65, 12))
        rrect(draw, (px1, py1 + 260, px1 + 520, py1 + 370), 22, fill=(5, 150, 105))
        draw.text((px1 + 115, py1 + 294), "Approve Swap", font=fnt(38, True), fill=(255, 255, 255))
        rrect(draw, (px1 + 544, py1 + 260, px2, py1 + 370), 22, fill=(245, 245, 244), outline=(214, 211, 209), width=2)
        draw.text((px1 + 635, py1 + 296), "Wait", font=fnt(36, True), fill=(68, 64, 60))
        y = py1 + 435
        for st, desc in [("STEP 1", "Alarm rings on customer & owner device"), ("STEP 2", "No action in 2 min → AUTO-SWAPS!"), ("STEP 3", "#6 called up · #5 shifts behind safely")]:
            rrect(draw, (px1, y, px2, y + 135), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
            draw.text((px1 + 28, y + 22), st, font=F_BADGE, fill=(225, 29, 72))
            draw.text((px1 + 28, y + 60), desc, font=F_BODY, fill=(28, 25, 23))
            y += 160

    elif sid == 6:
        draw.text((64, 195), "PRICE · CASH · KAMAI", font=fnt(56, True), fill=(28, 25, 23))
        draw.text((64, 270), "STAFF PERFORMANCE", font=F_TITLE, fill=(194, 65, 12))
        px1, py1, px2, py2 = draw_phone_shell(draw, 405, 1500, pop_y)
        rrect(draw, (px1, py1 + 10, px2, py1 + 140), 24, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 26, py1 + 32), "Edit Services & Prices", font=fnt(36, True), fill=(28, 25, 23))
        draw.text((px1 + 26, py1 + 84), "Inline edit ₹ price & minutes anytime", font=F_SMALL, fill=(87, 83, 78))
        draw_badge_right(draw, px2 - 20, py1 + 52, "OWNER ONLY", (255, 237, 213), (154, 52, 18))
        rrect(draw, (px1, py1 + 170, px2, py1 + 300), 24, fill=(236, 253, 245), outline=(167, 243, 208), width=2)
        draw.text((px1 + 26, py1 + 194), "Pending Cash Payments", font=fnt(36, True), fill=(6, 95, 70))
        draw.text((px1 + 26, py1 + 244), "Cash Now & Cash Later approval", font=F_SMALL, fill=(4, 120, 87))
        draw_badge_right(draw, px2 - 20, py1 + 210, "1-TAP APPROVE", (5, 150, 105), (255, 255, 255))
        rrect(draw, (px1, py1 + 332, px2, py1 + 700), 26, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 28, py1 + 358), "Daily Earnings  ·  UPI vs Cash", font=fnt(34, True), fill=(28, 25, 23))
        draw_badge_right(draw, px2 - 22, py1 + 356, "CSV", (28, 25, 23), (255, 255, 255))
        grow = ease_out_back(min(1.0, sec / 1.1))
        for i, (bh, col) in enumerate([(0.52, (15, 118, 110)), (0.88, (194, 65, 12)), (0.68, (15, 118, 110)), (0.96, (194, 65, 12)), (0.74, (15, 118, 110))]):
            bx = px1 + 52 + i * 150
            by_bot = py1 + 662
            by_top = int(by_bot - bh * 225 * grow)
            rrect(draw, (bx, by_top, bx + 98, by_bot), 14, fill=col)
        rrect(draw, (px1, py1 + 732, px2, py1 + 980), 26, fill=(28, 25, 23))
        draw.text((px1 + 28, py1 + 762), "CLICK ANY EMPLOYEE NAME", font=F_BADGE, fill=(251, 146, 60))
        draw.text((px1 + 28, py1 + 812), "Today & Lifetime Cuttings", font=fnt(36, True), fill=(255, 255, 255))
        draw.text((px1 + 28, py1 + 872), "Earned for Salon  ·  Commission", font=F_BODY, fill=(214, 211, 209))
        draw.text((px1 + 28, py1 + 920), "Private Ratings & Written Feedback", font=F_BODY, fill=(253, 186, 116))

    elif sid == 7:
        px1, py1, px2, py2 = draw_phone_shell(draw, 320, 1460, pop_y)
        draw.text((px1, py1 + 10), "Staff (Karigar) Panel", font=fnt(40, True), fill=(28, 25, 23))
        draw_badge_right(draw, px2, py1 + 12, "4-DIGIT PIN", (209, 250, 229), (6, 95, 70))
        rrect(draw, (px1, py1 + 110, px2, py1 + 275), 28, fill=(234, 88, 12))
        draw_centered_text(draw, py1 + 192, "START SERVICE", fnt(50, True), (255, 255, 255))
        rrect(draw, (px1, py1 + 310, px2, py1 + 475), 28, fill=(16, 185, 129))
        draw_centered_text(draw, py1 + 392, "FINISH SERVICE", fnt(50, True), (5, 46, 22))
        y = py1 + 520
        for ttl, desc in [("Name-Only Privacy", "No customer phone, payment or ratings shown"), ("Attendance & Leave", "Punch in, apply leave & view holidays"), ("Earned for Salon Today", "Clear count of services & total price")]:
            rrect(draw, (px1, y, px2, y + 142), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
            draw.text((px1 + 26, y + 24), ttl, font=fnt(34, True), fill=(28, 25, 23))
            draw.text((px1 + 26, y + 76), desc, font=F_SMALL, fill=(87, 83, 78))
            y += 166

    elif sid == 8:
        draw.text((64, 195), "QR + VOICE ALERT", font=F_TITLE, fill=(255, 255, 255))
        draw.text((64, 270), "+ 2-STEP RATINGS", font=F_TITLE, fill=(251, 146, 60))
        px1, py1, px2, py2 = draw_phone_shell(draw, 405, 1500, pop_y)
        rrect(draw, (px1, py1 + 10, px2, py1 + 145), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 26, py1 + 32), "Multi-Service Bill", font=fnt(36, True), fill=(28, 25, 23))
        draw.text((px1 + 26, py1 + 84), "Instant ₹ total + live wait estimate", font=F_SMALL, fill=(87, 83, 78))
        draw_badge_right(draw, px2 - 20, py1 + 54, "QR SCAN", (255, 237, 213), (154, 52, 18))
        rrect(draw, (px1, py1 + 175, px2, py1 + 305), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 26, py1 + 198), "On-Leave Staff Hidden", font=fnt(36, True), fill=(28, 25, 23))
        draw.text((px1 + 26, py1 + 248), "Unavailable staff shown with waitlist", font=F_SMALL, fill=(87, 83, 78))
        rrect(draw, (px1, py1 + 338, px2, py1 + 650), 26, fill=(255, 247, 237), outline=(234, 88, 12), width=5)
        draw_centered_text(draw, py1 + 392, "LOUD BILINGUAL VOICE ALERT", F_BADGE, (154, 52, 18))
        for i in range(9):
            bx = px1 + 145 + i * 62
            bh = int(34 + 66 * abs(math.sin(sec * 12 + i * 0.7)))
            rrect(draw, (bx, py1 + 498 - bh // 2, bx + 32, py1 + 498 + bh // 2), 16, fill=(234, 88, 12))
        draw_centered_text(draw, py1 + 590, "Hindi First  →  Then English", fnt(34, True), (28, 25, 23))
        mid = (px1 + px2) // 2
        rrect(draw, (px1, py1 + 688, mid - 12, py1 + 960), 24, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 32, py1 + 725), "STEP 1", font=F_BADGE, fill=(194, 65, 12))
        draw.text((px1 + 32, py1 + 775), "Rate Staff", font=fnt(38, True), fill=(28, 25, 23))
        draw.text((px1 + 32, py1 + 835), "Private —", font=F_BODY, fill=(87, 83, 78))
        draw.text((px1 + 32, py1 + 880), "Owner Only", font=F_BODY, fill=(87, 83, 78))
        rrect(draw, (mid + 12, py1 + 688, px2, py1 + 960), 24, fill=(236, 253, 245), outline=(167, 243, 208), width=2)
        draw.text((mid + 44, py1 + 725), "STEP 2", font=F_BADGE, fill=(5, 150, 105))
        draw.text((mid + 44, py1 + 775), "Rate Salon", font=fnt(38, True), fill=(6, 95, 70))
        draw.text((mid + 44, py1 + 835), "Public Avg", font=F_BODY, fill=(4, 120, 87))
        draw.text((mid + 44, py1 + 880), "on Website", font=F_BODY, fill=(4, 120, 87))

    elif sid == 9:
        draw.text((64, 210), "AAPKA DATA", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 300), "AAPKA CONTROL", font=F_HERO, fill=(110, 231, 183))
        items = [
            ("01", "Salon-isolated customer lists", "No other salon sees your added customers"),
            ("02", "Name-only employee screen", "Phone, payment & ratings stay hidden"),
            ("03", "Permission-only GPS location", "Fallback Coming button if GPS is off"),
            ("04", "Never sold or shared", "No third-party data selling or sharing"),
            ("05", "Account deletion control", "Delete account to remove stored data"),
        ]
        y = 450
        for i, (num, ttl, desc) in enumerate(items):
            ap = ease_out_back(max(0.0, min(1.0, (sec - i * 0.16) / 0.3)))
            dy = int((1.0 - ap) * 80)
            rrect(draw, (64, y + dy, W - 64, y + 180 + dy), 28, fill=(255, 255, 255, 28), outline=(16, 185, 129, 140), width=3)
            rrect(draw, (94, y + 50 + dy, 174, y + 130 + dy), 20, fill=(5, 150, 105))
            draw.text((112, y + 66 + dy), num, font=fnt(36, True), fill=(255, 255, 255))
            draw.text((206, y + 38 + dy), ttl, font=fnt(40, True), fill=(255, 255, 255))
            draw.text((206, y + 98 + dy), desc, font=F_SMALL, fill=(214, 211, 209))
            y += 206

    elif sid == 10:
        draw_centered_text(draw, 248, "Baari-Baari", fnt(88, True), (255, 255, 255))
        draw_centered_text(draw, 355, "7 DAYS FREE DEMO!", fnt(58, True), (251, 146, 60))
        rrect(draw, (64, 435 + pop_y, W - 64, 1520 + pop_y), 40, fill=(255, 255, 255))
        draw_centered_text(draw, 505 + pop_y, "MONTHLY PLANS  ·  NO HIDDEN FEES", F_BADGE, (87, 83, 78))
        for i, (nm, pr, st) in enumerate([("Starter", "₹199", "Up to 4 staff"), ("Pro", "₹349", "Up to 10 staff"), ("Advance", "₹599", "Up to 30 staff")]):
            bx = 104 + i * 296
            bg = (255, 247, 237) if i == 1 else (250, 247, 242)
            ol = (234, 88, 12) if i == 1 else (254, 215, 170)
            rrect(draw, (bx, 560 + pop_y, bx + 276, 800 + pop_y), 26, fill=bg, outline=ol, width=5)
            draw_centered_in(draw, bx, bx + 276, 615 + pop_y, nm, fnt(32, True), (28, 25, 23))
            draw_centered_in(draw, bx, bx + 276, 688 + pop_y, pr, F_PRICE, (194, 65, 12))
            draw_centered_in(draw, bx, bx + 276, 748 + pop_y, f"/mo · {st}", F_TINY, (87, 83, 78))
        rrect(draw, (104, 835 + pop_y, W - 104, 995 + pop_y), 26, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw_centered_text(draw, 888 + pop_y, "Full Software (One-Time Purchase)", fnt(34, True), (28, 25, 23))
        draw_centered_text(draw, 944 + pop_y, "Customized price — discuss with HelperImmerse", F_SMALL_B, (194, 65, 12))
        rrect(draw, (104, 1040 + pop_y, W - 104, 1475 + pop_y), 32, fill=(28, 25, 23))
        draw_centered_text(draw, 1110 + pop_y, "Aaj hi 7 din ka free demo shuru karein!", fnt(38, True), (251, 146, 60))
        draw_centered_text(draw, 1195 + pop_y, "WhatsApp:  +91 92564 78341", fnt(42, True), (255, 255, 255))
        draw_centered_text(draw, 1272 + pop_y, "Email:  laxmi.helperimmerse@gmail.com", fnt(34, True), (255, 255, 255))
        rrect(draw, (180, 1340 + pop_y, W - 180, 1420 + pop_y), 999, fill=(225, 29, 72))
        draw_centered_text(draw, 1380 + pop_y, "WhatsApp or Email ONLY — No Calls", fnt(30, True), (255, 255, 255))

    # Punchy white/copper impact flash on the first 0.14s of every cut!
    if sec < 0.14:
        alpha = int((1.0 - sec / 0.14) * 140)
        flash = Image.new("RGBA", (W, H), (255, 210, 175, alpha))
        im = Image.alpha_composite(im.convert("RGBA"), flash).convert("RGB")
        draw = ImageDraw.Draw(im, "RGBA")

    draw_chrome(draw, sc_idx, prog, sc)
    return im

def render_mp4():
    durations = [max(3.5, get_audio_duration(os.path.join(VO_DIR, f"scene_{sc['id']:02d}.mp3")) + 0.28) for sc in SCENES]
    print("V2 durations (s):", [round(x, 2) for x in durations], "TOTAL:", round(sum(durations), 2))
    build_master_audio(durations)

    bg_cache = {k: load_cover_img(k) for k in ("hook.jpg", "hero_owner.jpg", "salon_chair.jpg")}
    warm_bg = make_warm_bg()
    cream_bg = make_cream_bg()

    cmd = [
        FFMPEG, "-y", "-f", "rawvideo", "-vcodec", "rawvideo",
        "-s", f"{W}x{H}", "-pix_fmt", "rgb24", "-r", str(FPS), "-i", "-",
        "-i", MASTER_WAV,
        "-c:v", "libx264", "-preset", "fast", "-crf", "21", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
        OUT_MP4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for sc_idx, dur in enumerate(durations):
        n_frames = int(round(dur * FPS))
        print(f"V2 Scene {sc_idx+1}/10 ({n_frames} frames, {dur:.2f}s)...")
        for f in range(n_frames):
            sec = f / FPS
            prog = f / max(1, n_frames - 1)
            proc.stdin.write(render_frame(sc_idx, prog, sec, bg_cache, warm_bg, cream_bg).tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        raise RuntimeError("ffmpeg failed")
    print(f"DONE_V2: {OUT_MP4} ({os.path.getsize(OUT_MP4)/(1024*1024):.2f} MB)")

if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode in ("vo", "all"):
        asyncio.run(gen_vo())
    if mode in ("render", "all"):
        render_mp4()
