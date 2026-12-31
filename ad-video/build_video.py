import asyncio
import math
import os
import re
import subprocess
import sys
import wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import imageio_ffmpeg

BASE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(BASE, "assets")
VO_DIR = os.path.join(BASE, "vo")
OUT_MP4 = os.path.join(BASE, "baari-baari-9x16-ad.mp4")
MUSIC_WAV = os.path.join(BASE, "vo", "bg_music.wav")
MASTER_WAV = os.path.join(BASE, "vo", "master_audio.wav")
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

W, H = 1080, 1920
FPS = 24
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
F_HERO = fnt(76, True)
F_TITLE = fnt(62, True)
F_SUB = fnt(38, True)
F_BODY = fnt(32, True)
F_SMALL = fnt(27, False)
F_SMALL_B = fnt(28, True)
F_CAP = fnt(42, True)
F_PRICE = fnt(48, True)
F_BADGE = fnt(24, True)
F_TINY = fnt(22, True)

SCENES = [
    {
        "id": 1,
        "pill": "LOST CUSTOMER",
        "pill_color": (225, 29, 72),
        "bg": "hook.jpg",
        "cap": ["Customer walked out seeing the crowd?", "That's lost business right at your door."],
        "vo": "भीड़ देखकर कस्टमर लौट गया? ये सिर्फ एक कस्टमर नहीं, आपका सीधा नुकसान था!",
    },
    {
        "id": 2,
        "pill": "DAILY SALON CHAOS",
        "pill_color": (225, 29, 72),
        "bg": "warm",
        "cap": ["Constant wait questions, verbal leaves,", "mixed lines, and cash confusion."],
        "vo": "हर मिनट वही सवाल, भैया कितना टाइम लगेगा? कारीगर की छुट्टी ज़ुबानी, वॉक-इन और फ़ोन लाइन मिक्स, और शाम को कैश का हिसाब गड़बड़!",
    },
    {
        "id": 3,
        "pill": "MEET BAARI-BAARI",
        "pill_color": (194, 65, 12),
        "bg": "hero_owner.jpg",
        "cap": ["Meet Baari-Baari — run your entire", "salon calmly from one phone."],
        "vo": "अब शोर और रजिस्टर छोड़ो, लाओ बारी-बारी! आपके सैलून का पूरा कंट्रोल, सीधा आपके फ़ोन पर।",
    },
    {
        "id": 4,
        "pill": "SALON OWNER",
        "pill_color": (28, 25, 23),
        "bg": "cream",
        "cap": ["Walk-in, phone & QR in one live queue.", "Auto password + live TV screen mode."],
        "vo": "एक टैप में शॉप ओपन करें। वॉक-इन हो, फ़ोन बुकिंग हो या मिरर का क्यूआर, सब एक ही लाइन में! कस्टमर ऐड करते ही पासवर्ड रेडी, व्हाट्सऐप पर शेयर करें। और सैलून के टीवी पर लाइव नंबर दिखें!",
    },
    {
        "id": 5,
        "pill": "NO EMPTY CHAIR",
        "pill_color": (225, 29, 72),
        "bg": "warm",
        "cap": ["Late customer? Smart alarm suggests a swap", "and auto-moves the line in 2 minutes."],
        "vo": "पाँचवाँ कस्टमर लेट हो या दूर हो, तो आपकी कुर्सी खाली नहीं रहेगी! ऐप अलार्म बजाता है, और दो मिनट में जवाब न आए तो अगले कस्टमर को ऑटोमैटिकली आगे कर देता है।",
    },
    {
        "id": 6,
        "pill": "OWNER CONTROL",
        "pill_color": (28, 25, 23),
        "bg": "cream",
        "cap": ["Edit prices, approve cash & track earnings.", "Click any staff name for full performance."],
        "vo": "सर्विस और प्राइस खुद सेट करें। कैश एक टैप में अप्रूव करें। रोज़ की कमाई और कमीशन चार्ट रेडी! किसी भी कारीगर के नाम पर क्लिक करें, टोटल कटिंग्स, अर्निंग और प्राइवेट रेटिंग्स सब देखें।",
    },
    {
        "id": 7,
        "pill": "EMPLOYEE (KARIGAR)",
        "pill_color": (5, 150, 105),
        "bg": "salon_chair.jpg",
        "cap": ["4-digit PIN, big Start/Finish buttons,", "and name-only customer privacy."],
        "vo": "कारीगर को चाहिए बस आसान स्क्रीन! चार डिजिट पिन लॉगिन, हाज़िरी और लीव अप्लाई। बड़ा स्टार्ट और फिनिश बटन! कस्टमर का सिर्फ नाम दिखता है, मोबाइल नंबर हिडन। और आज सैलून को कितनी अर्निंग दी, साफ रिकॉर्ड!",
    },
    {
        "id": 8,
        "pill": "CUSTOMER EXPERIENCE",
        "pill_color": (194, 65, 12),
        "bg": "warm",
        "cap": ["QR booking, live wait & Hindi-English", "voice alerts. Two-step feedback built in."],
        "vo": "कस्टमर क्यूआर स्कैन करे, प्राइस और वेट टाइम तुरंत देखे! एक कस्टमर बचा हो या बारी आ जाए, फ़ोन पहले हिंदी में, फिर इंग्लिश में बोलकर बुलाता है! सर्विस खत्म होते ही प्राइवेट एम्प्लॉयी रेटिंग और पब्लिक सैलून रेटिंग!",
    },
    {
        "id": 9,
        "pill": "PRIVACY & TRUST",
        "pill_color": (5, 150, 105),
        "bg": "warm",
        "cap": ["Data is never sold or shared.", "Isolated, permission-based & deletable."],
        "vo": "आपका और आपके कस्टमर्स का डेटा किसी को बेचा या शेयर नहीं होता! कारीगर सिर्फ नाम देखता है। लोकेशन सिर्फ कस्टमर की परमिशन से ही चेक होती है। और अपना अकाउंट डिलीट करके डेटा हटा सकते हैं।",
    },
    {
        "id": 10,
        "pill": "7 DAYS FREE DEMO",
        "pill_color": (245, 158, 11),
        "bg": "warm",
        "cap": ["Start your 7-day FREE demo today!", "WhatsApp or Email only — no calls."],
        "vo": "आज ही सात दिन का फ्री डेमो शुरू करें! मंथली प्लान सिर्फ एक सौ निन्यानवे रुपये से, बिना हिडन फीस! या सीधा फुल सॉफ्टवेयर चाहिए तो हेल्पर इमर्स से कस्टमाइज़्ड प्राइस डिस्कस करें। कॉल न करें, बस व्हाट्सऐप करें या ईमेल भेजें!",
    },
]

# ==================== STEP 1: GENERATE HINDI VO VIA EDGE-TTS ====================
async def gen_vo():
    import edge_tts
    os.makedirs(VO_DIR, exist_ok=True)
    for sc in SCENES:
        out = os.path.join(VO_DIR, f"scene_{sc['id']:02d}.mp3")
        comm = edge_tts.Communicate(sc["vo"], VOICE, rate="+10%", pitch="+0Hz")
        await comm.save(out)
        print(f"VO saved: {out}")

def get_audio_duration(path):
    r = subprocess.run([FFMPEG, "-i", path], stderr=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", r.stderr)
    if not m:
        return 5.0
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))

def decode_mp3_to_pcm(path, sr=44100):
    r = subprocess.run(
        [FFMPEG, "-i", path, "-f", "s16le", "-acodec", "pcm_s16le", "-ac", "1", "-ar", str(sr), "-"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
    )
    arr = np.frombuffer(r.stdout, dtype=np.int16).astype(np.float32) / 32768.0
    return arr

def build_master_audio(durations, sr=44100):
    total_sec = sum(durations)
    total_samples = int(math.ceil(total_sec * sr))
    vo_track = np.zeros(total_samples, dtype=np.float32)

    cursor = 0.0
    for sc, dur in zip(SCENES, durations):
        mp3 = os.path.join(VO_DIR, f"scene_{sc['id']:02d}.mp3")
        pcm = decode_mp3_to_pcm(mp3, sr)
        start = int((cursor + 0.15) * sr)
        end = min(total_samples, start + len(pcm))
        vo_track[start:end] += pcm[: end - start]
        cursor += dur

    # Original upbeat commercial percussion + warm bass groove (118 BPM)
    t = np.arange(total_samples, dtype=np.float32) / sr
    bpm = 118.0
    beat_dur = 60.0 / bpm
    beat_phase = (t % beat_dur) / beat_dur
    bar_idx = np.floor(t / beat_dur).astype(np.int32)

    # Punchy soft kick on every beat
    kick_env = np.exp(-beat_phase * 14.0)
    kick_freq = 48.0 + 95.0 * np.exp(-beat_phase * 24.0)
    kick = np.sin(2 * np.pi * np.cumsum(kick_freq) / sr) * kick_env * 0.24

    # Crisp rhythmic off-beat shaker/hat
    rng = np.random.default_rng(42)
    noise = rng.uniform(-1, 1, total_samples).astype(np.float32)
    hat_phase = ((t + beat_dur * 0.5) % (beat_dur * 0.5)) / (beat_dur * 0.5)
    hat = noise * np.exp(-hat_phase * 28.0) * 0.045

    # Warm bass groove switching chords every 4 beats
    roots = np.array([110.0, 98.0, 87.31, 98.0], dtype=np.float32)
    root_freq = roots[(bar_idx // 4) % 4]
    bass_env = np.exp(-beat_phase * 4.5)
    bass = np.sin(2 * np.pi * root_freq * t) * bass_env * 0.11

    # Subtle bright pluck melody (dholak-inspired energetic commercial feel)
    notes = np.array([440.0, 523.25, 587.33, 659.25, 523.25, 493.88, 440.0, 392.0], dtype=np.float32)
    mel_phase = (t % (beat_dur * 0.5)) / (beat_dur * 0.5)
    mel_idx = (np.floor(t / (beat_dur * 0.5)).astype(np.int32)) % len(notes)
    mel = np.sin(2 * np.pi * notes[mel_idx] * t) * np.exp(-mel_phase * 9.0) * 0.032

    music = kick + hat + bass + mel
    # Fade in/out nicely
    fade_in = np.minimum(1.0, t / 0.8)
    fade_out = np.minimum(1.0, (total_sec - t) / 1.5)
    music *= np.maximum(0.0, fade_in * fade_out)

    # Mix voice clearly on top + soft limiter
    mix = vo_track * 1.15 + music * 0.42
    peak = max(1.0, float(np.max(np.abs(mix))))
    mix = np.clip(mix / peak * 0.94, -1.0, 1.0)

    # Write stereo 16-bit WAV
    stereo = np.stack([mix, mix], axis=1)
    pcm16 = (stereo * 32767.0).astype(np.int16)
    with wave.open(MASTER_WAV, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())
    print(f"Master audio written: {MASTER_WAV} ({total_sec:.2f}s)")

# ==================== STEP 2: VISUAL RENDERING HELPERS ====================
def load_cover_img(filename):
    path = os.path.join(ASSETS, filename)
    im = Image.open(path).convert("RGB")
    ratio = max(W / im.width, H / im.height)
    nw, nh = int(im.width * ratio * 1.14), int(im.height * ratio * 1.14)
    return im.resize((nw, nh), Image.Resampling.LANCZOS)

def ken_burns_crop(big_im, prog):
    extra_w = big_im.width - W
    extra_h = big_im.height - H
    # Smooth zoom-in effect by shrinking crop window slightly
    scale = 1.0 - 0.09 * prog
    cw = int(W + extra_w * scale)
    ch = int(H + extra_h * scale)
    x0 = (big_im.width - cw) // 2
    y0 = int((big_im.height - ch) * (0.35 + 0.2 * prog))
    return big_im.crop((x0, y0, x0 + cw, y0 + ch)).resize((W, H), Image.Resampling.BILINEAR)

def make_warm_bg():
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None]
    x = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    r = 28 + 50 * (y * 0.7 + (1 - x) * 0.3)
    g = 22 + 12 * (1 - y)
    b = 18 + 8 * (1 - x)
    # Soft copper glow top-right
    glow1 = np.exp(-(((x - 0.85) ** 2) / 0.14 + ((y - 0.14) ** 2) / 0.08))
    r = r + glow1 * 120
    g = g + glow1 * 38
    b = b + glow1 * 8
    # Soft emerald glow bottom-left
    glow2 = np.exp(-(((x - 0.15) ** 2) / 0.18 + ((y - 0.85) ** 2) / 0.1))
    r = r + glow2 * 10
    g = g + glow2 * 65
    b = b + glow2 * 58
    arr = np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB")

def make_cream_bg():
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None]
    x = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    r = np.full((H, W), 250.0, dtype=np.float32)
    g = np.full((H, W), 247.0, dtype=np.float32)
    b = np.full((H, W), 242.0, dtype=np.float32)
    glow = np.exp(-(((x - 0.82) ** 2) / 0.2 + ((y - 0.12) ** 2) / 0.12))
    g = g - glow * 16
    b = b - glow * 32
    arr = np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB")

def add_scrim(im, strength=1.0):
    arr = np.array(im, dtype=np.float32)
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None, None]
    alpha = (0.48 * np.exp(-y * 4.0) + 0.18 + 0.68 * (y ** 1.8)) * strength
    alpha = np.clip(alpha, 0, 0.90)
    dark = np.array([15, 12, 10], dtype=np.float32)
    arr = arr * (1 - alpha) + dark * alpha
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

def draw_phone_shell(draw, top, bottom):
    x1, x2 = 86, W - 86
    # Shadow
    rrect(draw, (x1 + 10, top + 16, x2 + 10, bottom + 16), 46, fill=(0, 0, 0, 95))
    rrect(draw, (x1, top, x2, bottom), 46, fill=(255, 255, 255), outline=(28, 25, 23), width=10)
    return x1 + 36, top + 36, x2 - 36, bottom - 36

def draw_overlay_chrome(draw, sc_idx, sc_prog, sc):
    # Top progress bar
    gap = 8
    total_w = W - 80
    seg_w = (total_w - gap * (len(SCENES) - 1)) / len(SCENES)
    for i in range(len(SCENES)):
        sx = 40 + i * (seg_w + gap)
        rrect(draw, (sx, 48, sx + seg_w, 57), 5, fill=(255, 255, 255, 85))
        if i < sc_idx:
            rrect(draw, (sx, 48, sx + seg_w, 57), 5, fill=(251, 146, 60))
        elif i == sc_idx:
            rrect(draw, (sx, 48, sx + max(8, seg_w * sc_prog), 57), 5, fill=(251, 146, 60))

    # Top-left pill + Top-right brand mark
    fg = (28, 25, 23) if sc["pill_color"] == (245, 158, 11) else (255, 255, 255)
    draw_pill(draw, 54, 88, sc["pill"], sc["pill_color"], fg)
    rrect(draw, (W - 260, 88, W - 54, 140), 999, fill=(28, 25, 23, 210))
    draw.text((W - 230, 100), "Baari-Baari", font=F_SMALL_B, fill=(255, 255, 255))

    # Large bold English Captions (max 2 lines, inside mobile safe margins!)
    cap_top = H - 320
    cap_bot = H - 140
    rrect(draw, (52, cap_top, W - 52, cap_bot), 30, fill=(12, 10, 9, 224), outline=(255, 255, 255, 45), width=2)
    lines = sc["cap"]
    draw_centered_text(draw, cap_top + 60, lines[0], F_CAP, (255, 255, 255))
    draw_centered_text(draw, cap_top + 118, lines[1], F_CAP, (253, 186, 116))

    # Subtle plan note
    draw_centered_text(draw, H - 95, "Features vary by plan  ·  Baari-Baari", F_TINY, (220, 215, 210))

def render_scene_frame(sc_idx, prog, bg_cache, warm_bg, cream_bg):
    sc = SCENES[sc_idx]
    if sc["bg"] == "warm":
        im = warm_bg.copy()
    elif sc["bg"] == "cream":
        im = cream_bg.copy()
    else:
        im = add_scrim(ken_burns_crop(bg_cache[sc["bg"]], prog), strength=0.95)

    draw = ImageDraw.Draw(im, "RGBA")
    sid = sc["id"]

    # ===== SCENE 1: HOOK =====
    if sid == 1:
        draw.text((64, 1220), "Bheed Dekh Kar", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 1315), "Customer Laut Gaya?", font=F_HERO, fill=(251, 146, 60))
        draw.text((68, 1430), "Har lauta customer = seedha nuksaan.", font=F_SUB, fill=(245, 240, 235))

    # ===== SCENE 2: PAIN =====
    elif sid == 2:
        draw.text((64, 210), "Har Din Wahi", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 300), "4 Salon Problems", font=F_HERO, fill=(251, 146, 60))
        cards = [
            ("01", "\"Kitna time", "lagega?\"", (225, 29, 72)),
            ("02", "Walk-in & phone", "line mix", (245, 158, 11)),
            ("03", "Staff chhutti", "zubaani", (14, 165, 233)),
            ("04", "Shaam ko cash", "hisaab gadbad", (194, 65, 12)),
        ]
        for idx, (num, l1, l2, col) in enumerate(cards):
            cx = 64 + (idx % 2) * 490
            cy = 480 + (idx // 2) * 440
            rrect(draw, (cx, cy, cx + 462, cy + 390), 34, fill=(255, 255, 255, 26), outline=(255, 255, 255, 55), width=3)
            rrect(draw, (cx + 30, cy + 34, cx + 114, cy + 102), 18, fill=col)
            draw.text((cx + 50, cy + 48), num, font=F_SUB, fill=(255, 255, 255))
            draw.text((cx + 30, cy + 170), l1, font=fnt(44, True), fill=(255, 255, 255))
            draw.text((cx + 30, cy + 230), l2, font=fnt(44, True), fill=(253, 186, 116))

    # ===== SCENE 3: HERO =====
    elif sid == 3:
        draw.text((64, 1180), "Pure Salon Ka Control", font=fnt(72, True), fill=(255, 255, 255))
        draw.text((64, 1274), "Seedha Phone Par", font=F_HERO, fill=(251, 146, 60))
        draw_pill(draw, 64, 1410, "Shop Open", (5, 150, 105), (255, 255, 255), F_SMALL_B)
        draw_pill(draw, 290, 1410, "Live Queue", (194, 65, 12), (255, 255, 255), F_SMALL_B)
        draw_pill(draw, 520, 1410, "Hindi + English", (28, 25, 23), (255, 255, 255), F_SMALL_B)

    # ===== SCENE 4: OWNER QUEUE + WALK-IN + QR + TV =====
    elif sid == 4:
        draw.text((64, 195), "Walk-In, Phone & QR", font=F_TITLE, fill=(28, 25, 23))
        draw.text((64, 272), "Ek Hi Live Line Me", font=F_TITLE, fill=(194, 65, 12))
        px1, py1, px2, py2 = draw_phone_shell(draw, 405, 1500)
        draw.text((px1, py1 + 10), "Live Queue Dashboard", font=fnt(38, True), fill=(28, 25, 23))
        draw_badge_right(draw, px2, py1 + 12, "SHOP OPEN", (209, 250, 229), (6, 95, 70))

        rows = [
            ("#4 Token", "Haircut · Walk-in", "IN CHAIR", (209, 250, 229), (6, 95, 70)),
            ("#5 Token", "Auto Password Ready", "WHATSAPP", (255, 237, 213), (154, 52, 18)),
            ("#6 Token", "Mirror QR Booking", "WAITING", (245, 245, 244), (68, 64, 60)),
        ]
        y = py1 + 115
        for tok, desc, btxt, bbg, bfg in rows:
            rrect(draw, (px1, y, px2, y + 148), 24, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
            draw.text((px1 + 26, y + 26), tok, font=fnt(38, True), fill=(28, 25, 23))
            draw.text((px1 + 26, y + 82), desc, font=F_SMALL, fill=(87, 83, 78))
            draw_badge_right(draw, px2 - 22, y + 50, btxt, bbg, bfg)
            y += 176

        # Dark TV Waiting Screen Card
        rrect(draw, (px1, y + 20, px2, y + 245), 26, fill=(28, 25, 23))
        draw.text((px1 + 30, y + 48), "LIVE TV WAITING SCREEN", font=F_BADGE, fill=(251, 146, 60))
        draw.text((px1 + 30, y + 100), "Now Serving: #4", font=fnt(40, True), fill=(110, 231, 183))
        draw.text((px1 + 30, y + 162), "Next Up: #5   ·   Waiting: #6", font=F_BODY, fill=(245, 240, 235))

        # QR + URL row
        rrect(draw, (px1, y + 275, px2, y + 365), 20, fill=(255, 247, 237), outline=(254, 215, 170), width=2)
        draw.text((px1 + 26, y + 302), "Salon URL + Printable Mirror QR Poster", font=F_SMALL_B, fill=(154, 52, 18))

    # ===== SCENE 5: SMART LATE SWAP 2-MIN AUTO =====
    elif sid == 5:
        draw.text((64, 200), "Late Customer?", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 290), "2-Min Auto-Swap", font=F_HERO, fill=(251, 146, 60))
        px1, py1, px2, py2 = draw_phone_shell(draw, 440, 1470)
        rem = max(0, 120 - int(prog * 95))
        pulse = int(8 + 6 * math.sin(prog * 18))
        rrect(draw, (px1 - pulse, py1 - pulse, px2 + pulse, py1 + 210 + pulse), 30, fill=(255, 241, 242), outline=(225, 29, 72), width=5)
        draw.text((px1 + 24, py1 + 28), "ALARM: Smart Swap Alert", font=fnt(36, True), fill=(159, 18, 57))
        draw_badge_right(draw, px2 - 20, py1 + 30, f"AUTO {rem//60:02d}:{rem%60:02d}", (225, 29, 72), (255, 255, 255))
        draw.text((px1 + 24, py1 + 102), "#5 customer is late / far away.", font=F_BODY, fill=(28, 25, 23))
        draw.text((px1 + 24, py1 + 148), "Call #6 customer next?", font=F_BODY, fill=(194, 65, 12))

        # Action buttons
        rrect(draw, (px1, py1 + 260, px1 + 520, py1 + 370), 22, fill=(5, 150, 105))
        draw.text((px1 + 115, py1 + 294), "Approve Swap", font=fnt(38, True), fill=(255, 255, 255))
        rrect(draw, (px1 + 544, py1 + 260, px2, py1 + 370), 22, fill=(245, 245, 244), outline=(214, 211, 209), width=2)
        draw.text((px1 + 635, py1 + 296), "Wait", font=fnt(36, True), fill=(68, 64, 60))

        # Flow cards
        steps = [
            ("Step 1", "Alarm rings on customer & owner device"),
            ("Step 2", "No action in 2 min? Line auto-swaps!"),
            ("Step 3", "#6 called up · #5 shifts behind safely"),
        ]
        y = py1 + 435
        for st, desc in steps:
            rrect(draw, (px1, y, px2, y + 135), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
            draw.text((px1 + 28, y + 22), st, font=F_BADGE, fill=(194, 65, 12))
            draw.text((px1 + 28, y + 60), desc, font=F_BODY, fill=(28, 25, 23))
            y += 160

    # ===== SCENE 6: OWNER PRICES, CASH, EARNINGS & STAFF =====
    elif sid == 6:
        draw.text((64, 195), "Price, Cash, Kamai &", font=F_TITLE, fill=(28, 25, 23))
        draw.text((64, 272), "Staff Performance", font=F_TITLE, fill=(194, 65, 12))
        px1, py1, px2, py2 = draw_phone_shell(draw, 405, 1500)

        rrect(draw, (px1, py1 + 10, px2, py1 + 140), 24, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 26, py1 + 32), "Edit Services & Prices", font=fnt(36, True), fill=(28, 25, 23))
        draw.text((px1 + 26, py1 + 84), "Inline edit ₹ price & minutes anytime", font=F_SMALL, fill=(87, 83, 78))
        draw_badge_right(draw, px2 - 20, py1 + 52, "OWNER ONLY", (255, 237, 213), (154, 52, 18))

        rrect(draw, (px1, py1 + 170, px2, py1 + 300), 24, fill=(236, 253, 245), outline=(167, 243, 208), width=2)
        draw.text((px1 + 26, py1 + 194), "Pending Cash Payments", font=fnt(36, True), fill=(6, 95, 70))
        draw.text((px1 + 26, py1 + 244), "Cash Now & Cash Later approval", font=F_SMALL, fill=(4, 120, 87))
        draw_badge_right(draw, px2 - 20, py1 + 210, "1-TAP APPROVE", (5, 150, 105), (255, 255, 255))

        # Animated Earnings Bar Chart
        rrect(draw, (px1, py1 + 332, px2, py1 + 700), 26, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 28, py1 + 358), "Daily Earnings  ·  UPI vs Cash", font=fnt(34, True), fill=(28, 25, 23))
        draw_badge_right(draw, px2 - 22, py1 + 356, "CSV EXPORT", (28, 25, 23), (255, 255, 255))
        bars = [(0.52, (15, 118, 110)), (0.88, (194, 65, 12)), (0.68, (15, 118, 110)), (0.96, (194, 65, 12)), (0.74, (15, 118, 110))]
        grow = min(1.0, prog * 2.2)
        for i, (bh, col) in enumerate(bars):
            bx = px1 + 52 + i * 150
            by_bot = py1 + 662
            by_top = int(by_bot - bh * 225 * grow)
            rrect(draw, (bx, by_top, bx + 98, by_bot), 14, fill=col)

        # Clickable Staff Modal Highlight
        rrect(draw, (px1, py1 + 732, px2, py1 + 980), 26, fill=(28, 25, 23))
        draw.text((px1 + 28, py1 + 762), "CLICK ANY EMPLOYEE NAME", font=F_BADGE, fill=(251, 146, 60))
        draw.text((px1 + 28, py1 + 812), "Today & Lifetime Cuttings", font=fnt(36, True), fill=(255, 255, 255))
        draw.text((px1 + 28, py1 + 872), "Earned for Salon  ·  Commission", font=F_BODY, fill=(214, 211, 209))
        draw.text((px1 + 28, py1 + 920), "Private Ratings & Written Feedback", font=F_BODY, fill=(253, 186, 116))

    # ===== SCENE 7: EMPLOYEE (KARIGAR) =====
    elif sid == 7:
        px1, py1, px2, py2 = draw_phone_shell(draw, 320, 1460)
        draw.text((px1, py1 + 10), "Staff (Karigar) Panel", font=fnt(40, True), fill=(28, 25, 23))
        draw_badge_right(draw, px2, py1 + 12, "4-DIGIT PIN", (209, 250, 229), (6, 95, 70))

        # Big START button
        rrect(draw, (px1, py1 + 110, px2, py1 + 275), 28, fill=(194, 65, 12))
        draw_centered_text(draw, py1 + 192, "START SERVICE", fnt(48, True), (255, 255, 255))

        # Big FINISH button
        rrect(draw, (px1, py1 + 310, px2, py1 + 475), 28, fill=(16, 185, 129))
        draw_centered_text(draw, py1 + 392, "FINISH SERVICE", fnt(48, True), (5, 46, 22))

        cards = [
            ("Name-Only Privacy", "No customer phone, payment or ratings shown"),
            ("Attendance & Leave", "Punch in, apply leave & view holiday calendar"),
            ("Earned for Salon Today", "Clear count of services & total price done"),
        ]
        y = py1 + 520
        for ttl, desc in cards:
            rrect(draw, (px1, y, px2, y + 142), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
            draw.text((px1 + 26, y + 24), ttl, font=fnt(34, True), fill=(28, 25, 23))
            draw.text((px1 + 26, y + 76), desc, font=F_SMALL, fill=(87, 83, 78))
            y += 166

    # ===== SCENE 8: CUSTOMER + VOICE + 2-STEP RATINGS =====
    elif sid == 8:
        draw.text((64, 195), "QR Booking, Voice &", font=F_TITLE, fill=(255, 255, 255))
        draw.text((64, 272), "2-Step Ratings", font=F_TITLE, fill=(251, 146, 60))
        px1, py1, px2, py2 = draw_phone_shell(draw, 405, 1500)

        rrect(draw, (px1, py1 + 10, px2, py1 + 145), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 26, py1 + 32), "Multi-Service Bill", font=fnt(36, True), fill=(28, 25, 23))
        draw.text((px1 + 26, py1 + 84), "Instant ₹ total + live wait estimate", font=F_SMALL, fill=(87, 83, 78))
        draw_badge_right(draw, px2 - 20, py1 + 54, "QR SCAN", (255, 237, 213), (154, 52, 18))

        rrect(draw, (px1, py1 + 175, px2, py1 + 305), 22, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw.text((px1 + 26, py1 + 198), "On-Leave Staff Hidden", font=fnt(36, True), fill=(28, 25, 23))
        draw.text((px1 + 26, py1 + 248), "Unavailable staff shown with waitlist", font=F_SMALL, fill=(87, 83, 78))

        # Voice Alert Wave
        rrect(draw, (px1, py1 + 338, px2, py1 + 650), 26, fill=(255, 247, 237), outline=(251, 146, 60), width=4)
        draw_centered_text(draw, py1 + 392, "LOUD BILINGUAL VOICE ALERT", F_BADGE, (154, 52, 18))
        for i in range(9):
            bx = px1 + 145 + i * 62
            bh = int(32 + 52 * abs(math.sin(prog * 14 + i * 0.7)))
            rrect(draw, (bx, py1 + 498 - bh // 2, bx + 32, py1 + 498 + bh // 2), 16, fill=(194, 65, 12))
        draw_centered_text(draw, py1 + 590, "Hindi First  →  Then English", fnt(34, True), (28, 25, 23))

        # 2-Step Rating Cards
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

    # ===== SCENE 9: TRUST & PRIVACY =====
    elif sid == 9:
        draw.text((64, 210), "Aapka Data,", font=F_HERO, fill=(255, 255, 255))
        draw.text((64, 300), "Aapka Control", font=F_HERO, fill=(110, 231, 183))
        items = [
            ("01", "Salon-isolated customer lists", "No other salon sees your added customers"),
            ("02", "Name-only employee screen", "Phone, payment & ratings stay hidden"),
            ("03", "Permission-only GPS location", "Fallback Coming button if GPS is off"),
            ("04", "Never sold or shared", "No third-party data selling or sharing"),
            ("05", "Account deletion control", "Delete account to remove stored data"),
        ]
        y = 450
        for num, ttl, desc in items:
            rrect(draw, (64, y, W - 64, y + 180), 28, fill=(255, 255, 255, 26), outline=(255, 255, 255, 55), width=2)
            rrect(draw, (94, y + 50, 174, y + 130), 20, fill=(5, 150, 105))
            draw.text((112, y + 66), num, font=fnt(36, True), fill=(255, 255, 255))
            draw.text((206, y + 38), ttl, font=fnt(40, True), fill=(255, 255, 255))
            draw.text((206, y + 98), desc, font=F_SMALL, fill=(214, 211, 209))
            y += 206

    # ===== SCENE 10: OFFER & CTA =====
    elif sid == 10:
        draw_centered_text(draw, 250, "Baari-Baari", fnt(84, True), (255, 255, 255))
        draw_centered_text(draw, 355, "7 DAYS FREE DEMO", fnt(56, True), (251, 146, 60))

        # White offer box
        rrect(draw, (64, 435, W - 64, 1520), 40, fill=(255, 255, 255))
        draw_centered_text(draw, 505, "MONTHLY PLANS  ·  NO HIDDEN FEES", F_BADGE, (87, 83, 78))
        plans = [("Starter", "₹199", "Up to 4 staff"), ("Pro", "₹349", "Up to 10 staff"), ("Advance", "₹599", "Up to 30 staff")]
        for i, (nm, pr, st) in enumerate(plans):
            bx = 104 + i * 296
            bg = (255, 247, 237) if i == 1 else (250, 247, 242)
            ol = (194, 65, 12) if i == 1 else (254, 215, 170)
            rrect(draw, (bx, 560, bx + 276, 800), 26, fill=bg, outline=ol, width=4)
            draw_centered_text_in(draw, bx, bx + 276, 615, nm, fnt(32, True), (28, 25, 23))
            draw_centered_text_in(draw, bx, bx + 276, 688, pr, F_PRICE, (194, 65, 12))
            draw_centered_text_in(draw, bx, bx + 276, 748, f"/mo · {st}", F_TINY, (87, 83, 78))

        rrect(draw, (104, 835, W - 104, 995), 26, fill=(250, 247, 242), outline=(231, 229, 228), width=2)
        draw_centered_text(draw, 888, "Full Software (One-Time Purchase)", fnt(34, True), (28, 25, 23))
        draw_centered_text(draw, 944, "Customized price — discuss with HelperImmerse", F_SMALL_B, (194, 65, 12))

        # CTA dark block
        rrect(draw, (104, 1040, W - 104, 1475), 32, fill=(28, 25, 23))
        draw_centered_text(draw, 1110, "Aaj hi 7 din ka free demo shuru karein!", fnt(38, True), (251, 146, 60))
        draw_centered_text(draw, 1195, "WhatsApp:  +91 92564 78341", fnt(42, True), (255, 255, 255))
        draw_centered_text(draw, 1272, "Email:  laxmi.helperimmerse@gmail.com", fnt(34, True), (255, 255, 255))
        rrect(draw, (180, 1340, W - 180, 1420), 999, fill=(225, 29, 72))
        draw_centered_text(draw, 1380, "WhatsApp or Email ONLY — No Calls", fnt(30, True), (255, 255, 255))

    draw_overlay_chrome(draw, sc_idx, prog, sc)
    return im

def draw_centered_text_in(draw, x1, x2, cy, text, font, fill):
    bb = draw.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    cx = (x1 + x2 - tw) // 2
    draw.text((cx, cy - th // 2 - bb[1]), text, font=font, fill=fill)

def render_mp4():
    durations = []
    for sc in SCENES:
        mp3 = os.path.join(VO_DIR, f"scene_{sc['id']:02d}.mp3")
        d = get_audio_duration(mp3) + 0.65
        durations.append(max(4.0, d))
    print("Scene durations (s):", [round(x, 2) for x in durations], "TOTAL:", round(sum(durations), 2))

    build_master_audio(durations)

    bg_cache = {
        "hook.jpg": load_cover_img("hook.jpg"),
        "hero_owner.jpg": load_cover_img("hero_owner.jpg"),
        "salon_chair.jpg": load_cover_img("salon_chair.jpg"),
    }
    warm_bg = make_warm_bg()
    cream_bg = make_cream_bg()

    cmd = [
        FFMPEG, "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-s", f"{W}x{H}",
        "-pix_fmt", "rgb24",
        "-r", str(FPS),
        "-i", "-",
        "-i", MASTER_WAV,
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "22",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-shortest",
        "-movflags", "+faststart",
        OUT_MP4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for sc_idx, dur in enumerate(durations):
        n_frames = int(round(dur * FPS))
        print(f"Rendering Scene {sc_idx+1}/10 ({n_frames} frames, {dur:.2f}s)...")
        for f in range(n_frames):
            prog = f / max(1, n_frames - 1)
            frame = render_scene_frame(sc_idx, prog, bg_cache, warm_bg, cream_bg)
            proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"ffmpeg failed with exit code {rc}")
    size_mb = os.path.getsize(OUT_MP4) / (1024 * 1024)
    print(f"DONE: {OUT_MP4} ({size_mb:.2f} MB)")

if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode in ("vo", "all"):
        asyncio.run(gen_vo())
    if mode in ("render", "all"):
        render_mp4()
