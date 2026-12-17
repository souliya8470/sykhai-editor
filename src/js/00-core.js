'use strict';
// ============================================================
//  Sykhai Editor — core: state, helpers, undo, factories
// ============================================================
// APP_VERSION  : 2.10
// APP_VERSION_PREV : 2.09
// APP_VERSION_PREV_OLDER : 2.08
// 2.10 : EXPORT on iPhone (Tar 2026-12-17: 'export from the phone has no sound and the picture freezes'). Found by reading the export code, NOT yet reproduced on a real iPhone: (a) the fast export decodes each clip's whole file for its sound (fxBuffer) — fails on phones for big clips and the clip then goes in silent without any message; (b) Safari's AAC AudioEncoder has known WebKit bugs (302253 wrong decoder description, 328491 first 1024 samples silent); (c) video elements on iOS often do not deliver the sought frame in time -> stale frames. Now: every export ends with a diagnostic line (path fast/realtime, device, aac-desc size, clips whose sound could not be decoded, stale frames) shown in the dialog; and on iPhone/iPad the export dialog offers '☁ ให้เซิร์ฟเวอร์ส่งออก' (the shop server exports with desktop codecs, file opens from the Approve dialog).
// 2.09 : AI on phones (Tar 2026-12-17, iPhone: 'create captions' -> error 'this clip has no audio or its audio is not analysed yet'). Cause: the audio analysis decodes the WHOLE video file in memory, which fails/never finishes on iPhone for big clips, and the AI buttons then gave up. Now: analyzeAudio keeps its running promise and remembers why it failed (m.audioErr); every AI button first calls ensurePcm(m) = wait for the running analysis, retry once, then play the clip once silently and record its sound in real time (captureAudioRT, 16 kHz). The error text now shows the real reason in [brackets].
// 2.08 : PHONE fixes (Tar 2026-12-17, iPhone video: 'screen is not full, the export button is cut off, import from the phone does not work'). Header on phones: 🥦 / ✅ / ⬇ are icon-only 40px buttons and the language select has a real width, so everything fits (export was at x=371..480 on a 390px screen); header also scrolls sideways as a safety. Import: the hidden file input is now visually hidden (not display:none) and accepts video/*,image/*,audio/* only; picking files now shows a toast ('importing N files' / 'no file chosen' / error) so a silent failure cannot happen.
// 2.07 : LOGIN with the Marketing Studio account (Tar 2026-12-10: 'log in with one account and every device is linked, like CapCut'). New login box (name + password = the Marketing Studio account, RPC ms_login) + Settings -> account box. Edge function editor-api checks the session and the owner's allow-list (tables editor_access, editor_config) and gives the device the shop-server address + password and the AI keys, fetched again at every start, so a new server address (e.g. a Cloudflare Tunnel) or key reaches every device by itself. Owner-only panel: choose which accounts may use the editor, set server address / password / keys. A not-allowed account loses the server password + keys on its device. Old ways (typed server password, #sk= link, v2.06 keys-on-server) still work. The hidden Chrome of the server export (JOBMODE) never asks for a login.
// 2.06 : AI keys (Claude / Gemini) follow the shop server (Tar 2026-12-10: opening the server's own address http://192.168.68.50:8787 showed empty keys, because keys are kept per browser address). Settings -> Save also sends the keys to the shop server (stored in its transcript store under '~sk-keys', so server.js needs no change); the first time a device connects to the server (once per session) it fills in the keys it is missing from there, and sends up keys that only exist here. Anyone with the server password can use those keys.
// 2.05 : 🥦 the new ingredient pictures take the place of the OLD ones (Tar 2026-11-26: 'the new pictures do not go in the old order/position, and have only the picture without the spoken name'). For each ingredient the old picture (emoji sticker or small loose picture overlapping its time, nearest to when it is said) is found; the new PNG is put at the same centre, same size, same start/duration, and the old picture is removed. The old name label (short text just under the old picture) is kept as it is; if there was none, the spoken name is added under the new picture (white, black outline). A picture put by an earlier run of the button counts as the old one (same place / label), so running again (e.g. after ↻ make again) replaces it, never doubles it. Undo (Cmd/Ctrl+Z) of the last run brings the old pictures back.
// 2.04 : 🥦 ingredient pictures show only 1-3 pieces (Tar 2026-11-26: the Indian gooseberry came out as a whole branch with ~10 fruits — hard to read when small in the video). The AI description now asks for a small count, the image prompt forbids branches / bunches / piles, and the description in the dialog is editable (e.g. 'two whole gooseberries') before pressing ↻ make again.
// 2.03 : 🥦 ส่วนผสม button (Tar 2026-11-26: 'AI finds what is said in the video, makes the real PNG pictures itself — no emoji, no manual download/upload'). AI reads the transcript -> list of ingredients with times -> a Gemini image model makes a realistic packshot on flat magenta -> keyed to a transparent PNG (cropped, soft edge) -> kept as library media 'ing|<key>' (re-used by later videos, no new AI cost) -> placed on V2 with pop-in/fade-out, optionally removing the emoji stickers in the same window. A dialog shows every picture first (make again / use my own PNG). The image-model names are tried in order (gemini-3.1-flash-image, gemini-3-pro-image, ...; localStorage sk_gimg goes first). NOT yet run against the real Gemini image API (written without access to it) — the keying + placing were tested offline.
// 2.02 : emoji stickers look the same everywhere (Tar 2026-11-26: the ingredient icons — broccoli, tomato, ginger — were realistic in the editor on his MacBook but cartoon-like in the final video that went to Facebook). Cause: an emoji is a font character; the editor drew it with the device's font (Apple on the Mac) but the ✅ approve export runs in a hidden Chrome on the shop's WINDOWS server, which has no Apple font and used Segoe UI Emoji. Now the first time an emoji is drawn (and whenever the project is saved / approved) it is painted once into a PNG stored in the project (D.emj), and every device draws that PNG — including the server export — so the final video = the editor preview. Projects opened for the first time on the Windows server (never opened on a Mac since this version) still fall back to the font and print a console warning; open + approve them from the Mac once.
// 2.01 : ✅ approve on the shop server failed with 'missing 2 clips: IMG_5477, IMG_5487' (Tar 2026-11-24) although both files are on the server (checked in D:\SykhaiEditor\media; server log: 'Error: load' while its hidden Chrome opened them). The pull is now retried 3 times before giving up, and the message says the clips could not be opened instead of 'missing'.
// 2.00 : iPhone preview went black after ~12 s (Tar's screen recording 2026-11-23, HUD 'NotAllowedError PAUSED'): iOS Safari only lets a <video> start without a finger tap if that very element was started by a tap before; clips 3+ got brand-new elements outside the tap and were refused. Fix (iOS only): play() starts+stops the first 5 clip elements muted inside the tap (unlockVideos); released elements are kept in SPARE with their WebAudio node and re-used for later clips; if a clip is still refused it is played muted so the picture never goes black.
// 1.99 : safe-zone presets (Tar 2026-11-23, after sending a screen recording of a real Facebook Reel): 'normal post (Reels)' top 14 / bottom 15 / side 10 — measured on the recording: caption starts at ~87% of the video height, like/share column occupies the right ~10% — and 'ad' top 14 / bottom 35 / side 6 (Meta ad guide, has the CTA bar). Pick it in Settings (or 'custom' numbers) and, right before building, on the AI storyboard page ('where the video will be posted'); the red-zone preview button follows it. Default stays 'ad' (the stricter one).
// 1.98 : Facebook safe zone + keep faces clear (Tar 2026-11-23): Facebook Reels/Stories cover the top 14%, bottom 35% and sides 6% of a 9:16 video with its own buttons/caption. Settings now hold these three numbers; AI cut-it-all asks Claude once per clip where the person's head is (top of hair to chin, remembered per file in sk_face) and puts the headline and the subtitle line into the free bands above the head / below the chin, inside the safe zone, narrower so they stay off the side margins (cramped framing shrinks the text). Applies to the headline, full subtitles and keyword subtitles+underline; the small footer disclaimer is left alone on purpose. New '🛡 red zones' button over the preview shows the covered areas.
// 1.97 : fix false green bar 'the server has a newer version of this project — Project 1' right after AI built videos (Tar 2026-11-23): the 'is the server copy newer' check was started for the old project, the answer arrived after the timeline had switched to the new video, and was compared against the NEW project's id. The check now remembers which project it asked about and drops the answer if the open project changed.
// 1.96 : AI cut-it-all (Tar 2026-11-23: pressed 'Create clip' and nothing happened): the button was silently locked while scenes were still un-reviewed. Now it never looks dead — clicking it with scenes left says how many, scrolls to the first un-reviewed scene and flashes it; new button 'approve all remaining scenes'; while building, the dialog shows each step (key phrases, video i/N, saving) with a running seconds clock and a 'still working, not stuck' note after 40 s on one step; the 🎤 line of a scene no longer lists a neighbouring sentence that overlaps the scene by only a few hundredths of a second (it made the dropped 249,000 price sentence look as if it was still inside the last scene); a second click while busy says so instead of doing nothing.
// 1.95 : AI cut-it-all — subtitle modes (Tar 2026-11-23): tick any of 'no subtitles' / 'full subtitles' / 'keyword subtitles' (v5.5 look: bold white, key phrase yellow, yellow underline) on the settings page and on the storyboard page; each ticked mode builds its own finished video (separate project) named '<concept> · <mode>' with the mode also saved in doc.desc, so 2-3 versions come from one storyboard without starting a new project. Keyword phrases come from Gemini once per clip (cached with the transcript).
// 1.94 : AI cut-it-all (Tar 2026-11-23): ◀ Back buttons — storyboard page → concepts page → settings page (settings, brief and clip choice are remembered; 'use previous result' skips straight forward at no AI cost); the storyboard page now also has the subtitle / footer text / music tick boxes so they can be changed right before building without re-running the AI.
// 1.93 : fix (Tar 2026-11-23: transcribing IMG_5483 stopped with "Expected ',' or ']' after array element in JSON") — the JSON reader for AI/Gemini answers now repairs the usual slips: missing commas between items, trailing commas, unescaped quotes inside a text value, and an answer cut off in the middle (keeps every complete item).
// 1.92 : CapCut-like multi-device (Tar 2026-11-23): a project's clips that are not on this device yet (still uploading from the other device) now show in the media list as cloud placeholders instead of being invisible; every 20 s the editor quietly pulls clips that finished uploading, and while Home is open it also looks for new projects from the server.
// 1.91 : favicon scissors now lie horizontally (handles left, blades right) like the logo in the app header; icon links carry ?v=version so Chrome reloads them.
// 1.90 : browser tab icon (favicon) + iPhone home-screen icon = the editor's scissors logo in the green rounded square, instead of the default globe (Tar 2026-11-23). Files: favicon.svg, favicon-32.png, apple-touch-icon.png in the repo root.
// 1.89 : new projects get numbered names like CapCut (Project 1, Project 2 ... in the UI language; next number = highest existing + 1) instead of every one being called New project; rename any time.
// 1.88 : clips that are only imported into a project (media bin, not on the timeline yet) are now sent to the shop server and pulled by other devices (Tar 2026-11-22: the phone showed only 6 of ~25 clips in older files — the other clips existed only in the Mac browser because only timeline clips were ever uploaded). Home sync also queues the bin clips of projects saved earlier.
// 1.87 : the older-files picker takes many files at once (Tar 2026-11-22): click toggles a file, Shift+click selects a range, Cmd/Ctrl+A selects all, Enter or the add-selected button adds them all to the project, Esc closes, select-all / select-none button.
// 1.86 : HOTFIX — a new project with imported clips but nothing on the timeline yet (Tar 2026-11-22: 6 clips imported, AI "cut it all" dialog open, then a page refresh) was never saved, so it disappeared from Home after a refresh (the project was only written when the timeline had a clip). Now a project is saved as soon as it has clips in its media bin. The clips themselves were never lost: they stay under "older files".
// 1.85 : spelling safety (Tar 2026-11-22: AI wrote "L-Citrulline" instead of L-CYSTEINE — the speech-to-text had misheard it and the old text stayed in the browser). (1) a corrected transcript on the shop server now replaces the older copy kept in this browser. (2) new glossary in settings (correct product / ingredient names, or "wrong => right" pairs): every Claude prompt gets the correct spellings, and the pairs are applied to every transcript the editor reads, so subtitles and key words are right too. Default list: VELARIS LC, L-CYSTEINE, PM 2.5.
// 1.84 : opening the Home page quietly pulls projects that exist only on the shop server (made by Claude or on another device) — before, they showed only after pressing 🔄 sync (Tar did not see the keyword-only v5.5 copy). Pull only, at most once a minute, no push, no media.
// 1.83 : iPhone stutter diagnosis (Tar's screen recording 2026-11-20: from the 3rd clip on the picture advances only ~5-12 f/s although render is 30/s and decode/proxy are fine: 540x960 H.264, keyframe every 1 s). Phone readout now shows per-clip decoded f/s (old counter read 0/negative at every clip change), drift, readyState, seconds buffered ahead, PAUSED + last play() rejection, and play()/seek calls per second, so the next recording shows WHY the clip is not running. No behaviour change.
// 1.82 : ✅ APPROVE button. When a video is OK, press ✅ อนุมัติ in the project: the project and its clips are saved to the shop server, the server opens a hidden Chrome of its own, exports the video there (fast export, no one has to keep a tab open), and sends the MP4 into Marketing Studio (edited_product_videos) so the other admins can use it. Manual export stays as before. Status (queued / exporting / sent / failed) shows on the button and in its dialog; a job can be cancelled.
// 1.81 : FAST EXPORT that works in the background. Export no longer plays the timeline and films it (that needs the tab in front); for each frame it seeks the clips to the exact time, draws it and sends it to the H.264 encoder (WebCodecs), and the sound is mixed offline (same volume / fades / ducking / voice effects) and encoded as AAC, then both go into an MP4 (mp4-muxer bundled). You can switch tabs or windows while it runs, and it is faster than real time. If the browser can't do it (no AAC / H.264 encoder, or audible clips with changed speed) it falls back to the old real-time way (with the v1.80 pause). Set localStorage sk_fastexp=0 to force the old way.
// 1.80 : Export no longer freezes when you leave the tab. Found in a real export (v5.5, 58 s): 48 s of it was ONE frozen picture, and the 0.13 s cover lasted 4 s — Chrome stops animation frames and slows timers to once a second in a tab that is hidden, covered or minimised, and the real-time capture recorded exactly that. Now the capture pauses (recorder + sound) the moment the tab is not visible, the title shows ⏸, and it carries on from the same second when you come back; it also waits for the tab to be visible before it starts.
// 1.79 : Cover picker like CapCut's. A big preview (up to 640 px tall) and, under it, a strip of real frames across the whole video: drag on the strip, hold the ‹ › buttons or press the ← → keys (Shift = 10 frames, Home/End = first/last) to choose the exact frame. The frames fill in one by one so the strip works at once. The playhead goes back to where it was when the window closes.
// 1.78 : Playhead as a real guide line. While you drag the end/start of a layer (or move it) the playhead no longer jumps along with the edge and stays put where you left it, the edge is pulled to it with a stronger magnet (14 px), and the line turns yellow when the edge is exactly on it. Before, the playhead followed the first dragged edge, so the next layer snapped to the wrong place and the ends never lined up. The player still shows the frame at the dragged edge while you drag.
// 1.77 : Text, captions, stickers, overlay pictures and sound effects now FOLLOW the main row. When a Video-1 clip is trimmed or stretched (drag an edge, the W/Q trim buttons, or the junction handle) everything on the other rows that belongs to that clip's speech moves with it (each time is mapped through the clip it was in: source time -> new timeline time), and everything after the clip moves by the same amount — so cutting out dead air no longer leaves the captions behind. Music (A1) stays put. A chain-link button next to the magnet turns this on/off (default on).
// 1.76 : Only the layers that hold something are shown (plus Video 1 and ONE thin "＋ new layer" strip on top to drop onto) — no more rows of empty layers. A new layer appears by itself when you drop something on the strip or when items would overlap; a layer that becomes empty disappears.
// 1.75 : Up to 40 layers (was 12): picture layers V1-V3 and text layers T1-T37; layers beyond the first six appear only when used (plus one empty spare on top). Tested with 30 items stacked at the same moment.
// 1.74 : More layers, and no more piling up on one layer. Moving or stretching an item (text, caption, picture...) so that it overlaps another item on the same layer now gives it a layer of its own — the nearest free layer above (then below), with a toast that says which. Six spare text layers (7-12) were added: they appear only when used, plus one empty spare on top, so the timeline stays tidy. Older projects keep their layer order. Adding text/stickers when every text layer is busy now also finds any free layer instead of stacking.
// 1.73 : Timeline like CapCut — (1) 0:00 is no longer glued to the edge of the row-name column: there is a 52 px empty strip before it, so the start of the timeline is easy to click and to hit with the playhead; (2) a "Cover" tile in that strip on the main row (Video 1) shows the chosen cover (or the first frame) and opens the cover picker when clicked. The row-name column keeps its old width (stored width is unchanged).
// 1.72 : Two sync bugs. (1) The big videos were sent to the shop server AGAIN on every project open/save (the top bar kept showing "☁ clip 27%" for minutes): the editor only asked the server which files it already has when the server had not answered yet, so it believed it had nothing. It now asks first (and refreshes every 20 s), skips every file that is already there with the same size, and re-checks right before each upload. (2) The green "server has a newer version" bar did not go away after choosing a button (its flex style overrode the hidden flag) — it now really hides.
// 1.71 : Play starts at once. Pressing play used to wait about a second (the 0.9 s pre-roll cap) before anything moved: the pre-roll re-positioned the videos on every 40 ms check, which restarted their seek each time, so "seeking" never finished. It now only re-positions a video when it is really off, so play starts in a few tens of milliseconds when the videos are already in place, and after a fresh click on the timeline it waits only until the frame is ready (~0.1-0.25 s measured on the project's real proxy files).
// 1.70 : Safer timeline editing — clips no longer swap places by accident. (1) A click or a wobbly tap on a clip never starts a move (6 px of real drag needed). (2) The trim zone is measured from the mouse: the outer 12 px of a clip (28% on a narrow one) always trims, and the white bracket handles are bigger on the selected clip. (3) Trimming or stretching an edge keeps the clip order fixed (the main row used to re-sort by clip centres, which could swap clips when a clip was stretched past its neighbour). (4) On the main row a clip must be dragged at least 28 px past a neighbour before they swap, however short the neighbour is. (5) After a drop that changed the order, a toast says so and reminds Ctrl+Z.
// 1.69 : Timeline zoom is anchored on the playhead (the red line) like CapCut — the slider, the +/- buttons and Ctrl/⌘ + scroll/pinch all zoom around it, so the line stays where it is on screen instead of the view jumping to another place; if the line is off-screen it is brought back into view.
// 1.68 : The green "server has a newer version" bar now belongs to the project it was raised for — it hides by itself when another project is opened (e.g. after "AI cut it all" builds a new project), instead of staying on screen and pointing at the old one.
// 1.67 : "AI cut it all" now picks the BEST TAKE across many clips — it groups lines that were spoken more than once (retakes, also across different clips), scores every transcript segment (clean start/end from the audio, fillers, stutters, cut-off recordings), builds each scene from whole sentences, never uses two takes of the same line, orders hook -> problem -> product -> how-to -> proof -> CTA, and always opens on the start of a complete hook sentence. Scene cards show the take score, warnings and the takes that were not used. Tick-box "เลือกเทคที่ดีที่สุด" (default on).
// 1.66 : Project page — square (1:1) thumbnails, project names may use 2 lines (the full name is also the tooltip), and a size slider (small ↔ large, remembered in this browser) like a file manager; project thumbnails made by the editor are sharper (270x480).
// 1.65 : Safer project sync — (1) opening a project no longer re-stamps it: it is saved/pushed only when its content really changed, so just having an old copy open can no longer overwrite a newer copy made elsewhere (by Claude, or on another computer); (2) while a project is open the editor checks the server every 30 s; if the server copy is newer a green bar asks "load the newer version" or "keep this computer's version", and saving of that project is paused until the person chooses.
// 1.64 : Auto-transcribe now covers EVERY video that comes into the editor (drag-and-drop, the file button, and the team/VELARIS inbox) — not only the team's clips. Same safety: a clip that already has a transcript (any project, this browser or the shop server; same name + size + length) is never sent again; one clip at a time; stops on the first error; phones skip it; switch in the AI tab. Clips restored from an old project are not transcribed by themselves.
// 1.63 : Auto-transcribe the team's clips — clips that arrive from VELARIS are transcribed by themselves (Lao = Gemini, Thai = chosen engine) and the text goes into the permanent transcript cache; a clip that already has a transcript (this browser or the shop server; same name + size + length, also when VELARIS put a random 8-hex prefix before the file name) is skipped so nothing is paid twice; one clip at a time, stops on the first error; switch in the AI tab; phones skip it
// 1.62 : Right-click menu on timeline clips (CapCut style: copy / cut / paste, duplicate, delete, split, trim, Mirror, rotate 90°, separate audio, Auto Cut, edit by text, hide clip; Ctrl/⌘ C X V keys) — Mirror moved out of the crowded inspector into it; the row where the magnet works is marked with 🧲 and dragging a clip on another layer explains it; ⚡ Auto Cut for ALL clips of the project in one go (AI tab, under Auto Cut) — same options as Auto Cut (silences, filler words, animated captions), no dialog per clip, one summary, one "undo everything"; shows which clips still need a (paid, for Lao) transcription before it starts. Made for VELARIS jobs with several raw clips.
// 1.61 : VELARIS link — clips that the VELARIS site PUTs into the server inbox as vl-<jobId>__<file>.mp4/.mov become the project "VELARIS | <jobId>" automatically (clips on Video 1; more clips for the same job are added to the same project, also when it is open or only exists on the server); exports of such a project are named vl-<jobId>_v001.mp4, v002 ... (one number per export) and go to /out on the shop server.
// 1.60 : Magnet drag like CapCut but stickier — dragging a Video-1 clip opens a slot (others slide away smoothly), the slot glows when the clip is pulled in (dead-zone, then rubber band, then free flight; insert point has hysteresis; phones buzz); Mirror (flip left-right / top-bottom) for video and image clips, in preview and export.
// 1.59 : ✂ Edit by text (AI tab, like Premiere's Transcript panel) — the transcript of a clip as clickable text with 3 tabs: text (click a word / sentence, Shift+click for a range, search box that highlights every match and can select them all), silences (length slider) and filler words; Delete cuts the picked parts from the timeline as Extract (close the gap) or Lift (leave the gap); ↶ undoes each delete, ▶ plays from the first cut. Lao transcripts made by Gemini have sentence times only, so Lao text is picked sentence by sentence (Thai Whisper transcripts have word times -> word by word). Reuses getTr / findSilences / findFillers / rippleCut; new liftCut. New file src/js/69-ztxtedit.js
// 1.58 : the shop's own Lao fonts — 219 more Lao families in the 🔤 font gallery (all weights of each family: Thin / Light / Regular / Medium / SemiBold / Bold / Black, 293 files in total; Noto Sans / Serif / Looped now have 9 weights). They are served by the shop server (/fonts/, licence not checked -> not in the public repo); the weight slider now goes 100-900 and works with every multi-weight family
// 1.57 : 🎨 text look pack (Text tab, first section) — 26 ready-made looks = Lao font + gradient fill + outline / 3D / glow + text animation; click = add at the playhead, drag onto the timeline or the preview (onto an existing text = change its look), or change the selected text's look from the inspector; NEW text properties it.grad (gradient fill, angle) and it.ext (3D extrusion) drawn in drawText; floating text toolbar above the selected text on the preview (edit words, font, colour / gradient, outline, glow & 3D, size, look, animation)
// 1.56 : 🚀 Auto Cut (AI tab, first card) — one button: transcribe once (Lao = Gemini, Thai = Whisper; cached) -> cut silences + exact-position filler words (+ retakes when a Claude key exists) -> animated captions (every word, or only the key words / prices chosen by AI; look + 1/2 rows chosen in the dialog, settings remembered) -> result dialog with “watch” and “undo everything” (one click back to before Auto Cut). Also: transcripts are now shared through the shop server (server.js /tr, folder <SykhaiEditor>/transcripts): saved there when transcribed, pulled by every other computer / phone that opens the same clip (name + size + length), checked right before any Gemini call and at start-up; ☁ sync button in “saved transcripts”. Needs the new server.js (restart start.bat once); without it everything still works from the browser cache.
// 1.55 : auto-captions — new options: 2 stacked rows for fast speech (the second row keeps the normal colour, only the spoken word is highlighted), minimum display time (a short caption is glued to the next one or held on screen until the next caption starts), keyword-only mode (Gemini reads the saved transcript and returns the key phrases of each sentence; the answer is saved with the transcript so it is not asked twice), calm default animations (new “soft” text animations), and a font choice from the Lao font library inside the caption dialog.
// 1.54 : server.js CORS — the shop server now lists / echoes the allowed request headers instead of '*' (iPhone Safari may refuse '*' and then every call from editor.touktashop.online to the shop server fails with “Load failed”); the editor page itself is unchanged except for the new number. The server only picks this up after start.bat is restarted
// 1.53 : iPhone — fields inside dialogs are 16 px on touch screens, so Safari no longer zooms the whole page (and leaves it scrolled sideways with the Save button off-screen) when a field such as the server address / password is tapped
// 1.52 : settings dialog on phones — the “copy staff link” row now wraps (the hint and the green/red pill no longer push the dialog wider than the screen); when the server address / password are empty the red pill says “enter the server address and password first” and the long explanation goes on its own line
// 1.51 : “copy staff link” now shows a green “✔ copied” pill right next to the button inside the settings dialog (the old toast was hidden behind the dialog, so it looked like nothing happened); falls back to a hidden-textarea copy when the clipboard API is blocked, and to a select-and-copy box if that fails too; red pill on failure
// 1.50 : staff link — ⚙ settings has “copy staff link”: one link (editor.touktashop.online/#sk=…) that fills in the shop-server address + password on any device (the part after # never goes to a server; the user confirms before it is saved); away from the shop (internet address, phone) project videos are pulled as the light 540p copy with a real progress bar (MB / %), cancel, automatic resume if the connection drops; a visible “⬇ pull files from server” button appears whenever the open project has missing videos; ⚙ option to always use light copy / always originals; export still fetches the originals
// 1.49 : Lao font library — 🔤 font picker in the text inspector: 4 formal fonts (Noto Sans / Serif / Looped, Phetsarath) + 44 free decorative Lao fonts (handwritten, script, brush, painted, traditional, fancy, stencil; SIL OFL, commercial use OK). Gallery with live samples of your own text and category filter; fonts are lazy-loaded from fonts/ (not embedded in index.html), preloaded before preview/export; falls back to editor.touktashop.online/fonts/
// 1.48 : permanent transcript cache — every transcript is stored in the browser (own IndexedDB 'sykhai-tr') under the clip's file name + size + length, so the same video is never sent to Gemini twice (any project, after reload); the AI tab shows it instantly and says it was free; 'transcribe again' needs a confirm; new 📁 manager to download each transcript as <video name>.transcript.json, import it back on another computer, or delete it
// 1.47 : Dead Air list — the silence dialog now lists every silent gap (timeline time + length): tap the time to jump there, ▶ to listen around it, ✂ to delete that one, tick several and delete them together, select / un-select all; min length and head/tail padding sliders re-build the list; each delete can be undone
// 1.46 : "Test Gemini" button (AI tab, step 1) — sends the first 20 s of the clip to several Gemini models, shows the answers side by side with the time taken, one tap makes a model the default; transcription now uses the model's own thinking (like the Gemini website) and gemini-3.8-flash first; time-out 120 s
// 1.45 : Gemini call can no longer hang — 90 s time-out per try, "low thinking" for Gemini 3 models (much faster transcription), the progress box says which model / try it is on
// 1.44 : Gemini model list refreshed (gemini-2.5-flash is retired for new keys): flash-latest -> 3.8 flash -> 3.7 flash -> 3.5 flash-lite; a retired / unknown model is skipped at once instead of stopping the job
// 1.43 : Gemini "model is busy" (503 / 429) no longer stops the job — it retries 3 times, then tries two other Gemini models before giving up
// 1.42 : animated auto-captions (like the AutoCaptions plugin) — AI card "Animated captions": pick a look (8), pick one of the 22 text animations, words per caption, position, and the spoken word changes colour (karaoke highlight, current word or keep); live preview; makes one text clip per caption with the highlight timing inside it
// 1.41 : text animation pack — 22 ready-made animations (fade / float / pop / drop / blur / slide / zoom / spin / typewriter / wave / shine sweep / glow pulse / neon flicker / rainbow / impact / glitch / cinematic / elastic / wipe-write / card flip / line rise / beat pulse) in a gallery pop-up with real moving previews of your own text (✨ button in the Text tab and in the text inspector); units are words / letters / lines (Lao & Thai are split with Intl.Segmenter, prefix vowels stay glued to their consonant), speed and split mode adjustable, colour / stroke / glow of the clip are kept; rendered by the same drawText so the export matches
// 1.40 : Motion Tween (like Premiere Pro) — cut a clip in 2, set position / size of each part, pick a motion style (8 eases: smooth, slow start/end, linear, burst, overshoot, bounce, elastic) in the Transitions tab (click or drag onto the cut) and the picture glides from part 1 to part 2 by itself, no keyframes; one-click "cut at playhead + tween" button, length slider, animated tile previews, ⤳ marker on the cut; FIX: the AI buttons in the right inspector (✂ cut silences, 🎙 analyse, ✨ enhance, translate) did nothing because the AI object was not reachable from the inspector click handler
// 1.39 : smoother scrubbing — a low-res frame cache (one picture every ~0.2 s of each clip on the timeline, built quietly in the background while idle) is shown instantly while dragging the playhead / a clip instead of black or a stale frame, the exact frame replaces it when the real seek lands; the timeline lane-name column can be dragged wider/narrower (grip at the right edge of the ruler corner, remembered); the version number is shown on the Home page too
// 1.38 : the chosen cover is also put in front of the exported video as its first frames (~0.13 s, tick box in the export dialog, on by default) so Facebook / TikTok / players take it as the thumbnail by themselves; the JPG is still downloaded next to the MP4
// 1.37 : CapCut-style editing feel — magnetic main track (clips glued end to end, others slide while you drag, no overlaps), media dropped from the bin snaps to 00:00 / playhead / clip edges (empty timeline = exactly 0) with a drop line, Cover picker (🖼 pick any frame; saved in the project, project-card picture, JPG downloaded next to the MP4), all controls white + thinner lines (sliders, playhead 1 px, selection), live preview while scrubbing/trimming/moving (one seek in flight, jumps to the latest), ruler with minor ticks and frame counting up to 1200 px/s, empty lanes fold to a thin strip
// 1.36 : free layers (every picture lane takes video / image / text / sticker; lanes are numbered by stack position), fade in/out now audibly follows the dragged handle (squared ramp), left tab bar keeps fixed-size tabs with ‹ › scroll arrows when narrow, 2nd computer pulls the whole reference library from the server (inbox/done is listed and served)
// 1.35 : layers like CapCut / Photoshop — the timeline now lists the stack top-down (top lane = drawn on top in the preview and the export; before, V1 was listed first but drawn at the bottom); ▲▼ on every video/text lane move that layer up or down the stack (saved per project in D.lorder)
// 1.34 : the editor now checks the shop-server inbox every minute while open (desktop) and pulls new reference clips into the library by itself — no need to press the 📥 button
// 1.33 : Home shows only the projects; the reference-video library moved to its own page (one button with the clip count -> library page with back button and a search box), so 100-200 clips no longer crowd the Home page; ref cards show a Thai/Lao tag; N8N pick = top 20 Thai by plays (Lao list has no view counts)
// 1.32 : per-project media bin — a new project shows only its own media (D.bin = ids imported/added in that project + ids used by its clips); media from other projects live under 📂 older files (re-add with one tap, or delete for good); the × on a bin item removes it from this project only; AI/food/analyzer lists use the project's media only
// 1.31 : reference-video library kept apart from projects (Home page 📚 section; not in the media bin, not synced, not used by AI cut-it-all; clips pulled from the server inbox and files named <tiktok id>.mp4 are moved there automatically); media bin grid auto-fills columns (more columns + smaller thumbs when the panel is widened, CapCut-style); thumbnails 360 px / q.85 (old ones upgraded in the background); Home project cards about half the size
// 1.30 : inbox — the shop server can fetch TikTok reference clips by itself (yt-dlp, asked by N8N) into an inbox folder; the editor pulls them into the media list (🔬 analyzer button + automatic on desktop start-up); imported files move to inbox/done
// 1.29 : reference-video analyzer (AI tab 🔬) — measures how a sample short video is edited, fully in the browser: shots / cuts per 10 s / cuts in the first 3 s / hard vs soft vs flash vs dip transitions / motion level / colour (brightness, saturation, contrast, warmth) / audio type + BPM; auto-crops static phone-app chrome of screen recordings; optional Claude look at text overlay, hook type and structure; results stored locally and exported as reference-videos.json with the `style` blocks filled in + grouped summary (language/category)
// 1.28 : food one-tap — 🍜 drop food clips and press one button: local best-moment picker (sharpness/exposure/colour/motion per clip), optional AI shot order + hook text, beat detection of the imported music (local, free) with cuts landing on the beat, picked look applied (grade, short mix transition, slow push zoom); 🎵 beat-snap for an existing timeline; 3 food looks (cafe warm, vivid food, street food); transitions no longer extend a clip past the end of its source
// 1.27 : style presets tab (9 trend looks: neon big text, flash sale, talking review, soft & clean, cinematic, vintage, before/after, glitch Y2K, dark luxe) — animated preview on the project's own footage, one click applies grade + transitions + zoom + text/subtitle style + sticker bursts (undoable); new glowing condensed/neon-script text styles, glow on text, starburst/rays/grid stickers
// 1.26 : Kitti-style AI editing (AI tab) — ⭐ "let AI cut it all" wizard (many clips -> 3 story angles -> storyboard approved scene by scene, revise by typing -> 9:16 timeline with subtitles, extra angles saved as projects); ✨ auto cut (silence + filler words เอ่อ/อืม + AI retakes in one reviewed list); 💬 auto subtitles from the transcript (optional Lao/Thai translation, editable list, 2 new subtitle text styles)
// 1.25 : play pre-roll — the clock starts only after every layer at the playhead has its frame decoded (max 0.9 s); fixes the first seconds of playback running at 5-12 fps on iPhone while the playhead already moved
// 1.24 : phones show a compact live readout in the player bar while playing (render/s, ms, sync ms, decoded f/s + drift, layers, paused/muted counts) so every screen recording carries numbers
// 1.23 : iPhone fix — Safari on iOS lets only one un-muted video play at a time, stacked layers fought each other (play/pause ping-pong, sync 40-60 ms). Now only the loudest layer is un-muted on iOS; play() retries throttled; HUD shows paused/muted/play errors
// 1.22 : performance overlay (tap the version text while playing): loop rate, render/sync/ui ms, per-video decoded frames/s, dropped frames, drift
// 1.21 : player bar shows the proxy state next to the version (⚡ light copies in use / total, plus reason code); tapping it retries
// 1.20 : proxy copies already on the server are used even when the server has no ffmpeg (can be placed by hand)
// 1.19 : proxy videos — shop server makes a light 540p SDR copy (ffmpeg, auto-installed) of every uploaded video; phones preview/download the copy instead of the 4K HDR original, export swaps back to the originals
// 1.18 : phone playback performance — preview capped at ~30 fps while playing, adaptive preview resolution (auto 100/75/50%), seek-thrash guard for heavy 4K clips, tap the version text in the player bar to show a live ms/fps/quality readout
// 1.17 : smooth timeline follow while playing (continuous scroll instead of page jumps, GPU-moved playhead); version number shown in the player bar on phones
// 1.16 : per-track lock / hide picture / mute icons on the timeline (saved with the project, respected by playback and export); 5 more colour filters (vintage, faded, drama, pop, cool tone)
// 1.15 : HOTFIX for 1.14 (text did not render: layoutText lacked H) + MyCut-style left panes — text styles and stickers drawn as real previews over the project's own footage, emoji categories, new Animation tab (in/out/combo) with live hover previews, tab order like MyCut
// 1.14 : aspect ratio selector in the player (9:16, 1:1, 4:5, 16:9, 4:3) — preview, overlay handles and MP4 export follow the project size; text/blur scale by the short side
// 1.13 : MyCut-style look — rounded card panels, icon tabs on the left, media filter (all/video/image/audio), teal timecode + big round play button, inspector sections as cards with their own reset button
// 1.12 : CapCut-style clip look (teal, thumbnails, timecode label), fade in/out handles on clips, tabbed inspector (Video/Audio/Speed/Animation/Adjust), number boxes + reset on every slider, blend/canvas/chroma key/masks, voice changer, clip animations, curves/colour wheel/HSL
// 1.11 : CapCut-style timeline toolbar (import, undo/redo, split, trim left/right Q/W, delete, ripple delete, markers M, magnet on Video 1, snapping toggle, zoom fit/in/out)
// 1.10 : Save-now button in the editor header; Settings button on the Home page (needed on phones to enter the server password); Home header wraps on narrow screens
// 1.09 : UI language selector (Lao / Thai / English) in header + home; dictionary-based DOM translation, Noto Sans Lao for Lao; user content protected with translate=no
// 1.08 : draggable panel splitters (left/right/timeline height, saved), draggable track heights, tall clips show waveform + draggable volume line, live level meter
// 1.07 : click a file in the media bin to watch it in the preview in real time (play/pause/seek) before adding it to the timeline
// 1.06 : editing style guide (paste notes from ChatGPT brainstorming) used by key-points + 4-variant AI
// 1.05 : editor page can be served by the shop server itself (same-origin, avoids Chrome local-network blocking); server URL auto-set
// 1.04 : home file server (server/server.js): projects + source media + finished videos stored on shop server; manual sync; auto-download missing media on open
// 1.03 : Home page (project list), per-project autosave in IndexedDB, rename/duplicate/delete
// 1.02 : imported media persisted in IndexedDB (survives reload/new version), missing-file labels
// 1.01 : animated hover previews for transitions/effects, drag transitions/effects onto timeline junctions/clips, junction (+) markers
// 1.00 : first full build (timeline, transitions, effects, text, audio, AI hooks, export)
const APP_VERSION = '2.10';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const fmt = (t) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = t % 60; return String(m).padStart(2, '0') + ':' + s.toFixed(1).padStart(4, '0'); };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// span that the UI-language translator must not touch (user content)
const escN = (s) => '<span translate="no">' + esc(s) + '</span>';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const EASE = {
  lin: t => t,
  out: t => 1 - Math.pow(1 - t, 3),
  in: t => t * t * t,
  io: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  back: t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  elastic: t => t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - .75) * (2 * Math.PI) / 3) + 1,
  expo: t => t >= 1 ? 1 : 1 - Math.pow(2, -10 * t),
  bounce: t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375; return n * (t -= 2.625 / d) * t + .984375; },
};

// ease choices for Motion Tween [key, label]
const EASE_LIST = [['io', 'นุ่มต้น-นุ่มท้าย'], ['out', 'ชะลอท้าย'], ['in', 'ออกตัวช้า'], ['lin', 'ความเร็วคงที่'], ['expo', 'พุ่งแล้วค่อยหยุด'], ['back', 'เลยแล้วดึงกลับ'], ['bounce', 'กระดอน'], ['elastic', 'ยืดหยุ่น (สปริง)']];
const bus = new EventTarget();
const emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));
const on = (n, fn) => bus.addEventListener(n, e => fn(e.detail));

// media registry (not serialised): id -> {id,name,type,url,file,duration,w,h,img,thumb,peaks}
const MEDIA = new Map();

const TRACKS = [
  { id: 'V1', kind: 'video', label: 'วิดีโอ 1' },
  { id: 'V2', kind: 'video', label: 'วิดีโอ 2 / ภาพแทรก' },
  { id: 'V3', kind: 'video', label: 'ภาพซ้อน' },
  { id: 'T1', kind: 'text', label: 'ข้อความ 1' },
  { id: 'T2', kind: 'text', label: 'ข้อความ 2' },
  { id: 'T3', kind: 'text', label: 'ข้อความ 3' },
  { id: 'A1', kind: 'audio', label: 'เพลง' },
  { id: 'A2', kind: 'audio', label: 'เสียงเอฟเฟกต์' },
];
const MAX_LAYERS = 40;   // v1.75: picture layers V1-V3 + T1..T37
for (let n = 4; n <= MAX_LAYERS - 3; n++) TRACKS.splice(TRACKS.findIndex(t => t.id === 'A1'), 0, { id: 'T' + n, kind: 'text', label: 'ข้อความ ' + n });
const TRACK_KIND = Object.fromEntries(TRACKS.map(t => [t.id, t.kind]));
// free layers: every picture lane (V1-V3, T1-T3) takes ANY visual clip (video, image, text, sticker); only sound lanes are separate
const LANE = id => TRACK_KIND[id] === 'audio' ? 'audio' : 'visual';
const trSt = id => (D && D.tst && D.tst[id]) || {};   // per-track state: lock / hide (picture) / mute (sound)
function trToggle(id, k) {
  D.tst = D.tst || {}; const st = D.tst[id] = D.tst[id] || {}; st[k] = !st[k];
  if (k === 'lock' && st.lock && SEL) { const it = getItem(SEL); if (it && it.track === id) select(null); }
  commit('track'); if (typeof DIRTY !== 'undefined') DIRTY = true; renderTimeline();
}
const RENDER_ORDER = TRACKS.filter(t => t.kind !== 'audio').map(t => t.id);   // default stack, bottom -> top
const BASE_LANES = 6;   // layers the saved order must contain (older projects)
// layer stack of the open project, bottom -> top. The timeline shows it top-down (top lane = top layer, like CapCut / Photoshop).
function layerOrder() {   // v1.74: older projects saved a 6-layer order — the new spare layers are appended on top
  const d = D && D.lorder; if (!Array.isArray(d)) return RENDER_ORDER;
  const k = d.filter(x => RENDER_ORDER.includes(x)); if (!RENDER_ORDER.slice(0, BASE_LANES).every(x => k.includes(x))) return RENDER_ORDER;
  return RENDER_ORDER.every(x => k.includes(x)) ? k : [...k, ...RENDER_ORDER.filter(x => !k.includes(x))];
}
function visLayers() {   // layers shown in the timeline, bottom -> top: V1 + every layer that holds something + ONE empty strip on top to drop onto (a new layer)
  const lo = layerOrder(), used = new Set(D.items.map(i => i.track)); used.add('V1');
  let top = -1; lo.forEach((id, i) => { if (used.has(id)) top = i; });
  const spare = lo.slice(top + 1).find(id => !used.has(id)) || lo.find(id => !used.has(id));
  return lo.filter(id => used.has(id) || id === spare);
}
function layerMove(id, dir) {            // dir: 'up' = bring toward the top of the stack, 'down' = send toward the bottom
  const o = layerOrder().slice(), vis = visLayers(), vi = vis.indexOf(id), nb = vis[dir === 'up' ? vi + 1 : vi - 1]; if (vi < 0 || !nb) return;
  const i = o.indexOf(id), j = o.indexOf(nb); [o[i], o[j]] = [o[j], o[i]]; D.lorder = o; commit('track'); if (typeof DIRTY !== 'undefined') DIRTY = true; renderTimeline();
}

function newDoc() { return { pid: uid(), created: Date.now(), name: T('โปรเจกต์ใหม่'), w: 1080, h: 1920, fps: 30, items: [], markers: [], duckLevel: 0.22, ver: 1, bin: [] }; }
let D = newDoc();
// per-project media bin: D.bin = media ids the user imported/added into THIS project (plus any id used by a clip)
function binSet() { const s = new Set(D.bin || []); for (const i of D.items) if (i.mediaId) s.add(i.mediaId); return s; }
function binAdd(id) { if (!D.bin) D.bin = []; if (!D.bin.includes(id)) { D.bin.push(id); emit('doc', 'bin'); } }
function binDel(id) { if (D.bin) D.bin = D.bin.filter(x => x !== id); emit('doc', 'bin'); }
// media that belong to this project (no reference clips, no hidden/builtin)
function projMedia() { const bs = binSet(); return [...MEDIA.values()].filter(m => !m.hidden && !m.ref && !m.builtin && bs.has(m.id)); }
let SEL = null;             // selected item id
const getItem = (id) => D.items.find(i => i.id === id);
const projectEnd = () => D.items.reduce((m, i) => Math.max(m, i.start + i.dur), 0);
const itemsOn = (tr) => D.items.filter(i => i.track === tr).sort((a, b) => a.start - b.start);

// ---------- undo / redo ----------
let HIST = [], HPOS = -1;
function commit(label) {
  if (typeof magnetFix === 'function') magnetFix(label);
  const snap = JSON.stringify(D);
  if (HIST[HPOS] === snap) { emit('doc'); return; }
  HIST = HIST.slice(0, HPOS + 1); HIST.push(snap); if (HIST.length > 120) HIST.shift(); HPOS = HIST.length - 1;
  emit('doc', label);
}
function undo() { if (HPOS > 0) { HPOS--; { const b = D.bin; D = JSON.parse(HIST[HPOS]); if (b) D.bin = b; } if (SEL && !getItem(SEL)) SEL = null; emit('doc', 'undo'); emit('sel'); } }
function redo() { if (HPOS < HIST.length - 1) { HPOS++; { const b = D.bin; D = JSON.parse(HIST[HPOS]); if (b) D.bin = b; } if (SEL && !getItem(SEL)) SEL = null; emit('doc', 'redo'); emit('sel'); } }
function select(id) { SEL = id; emit('sel'); }
bus.addEventListener('doc', twRebuild);

// ---------- keyframes ----------
const XF0 = () => ({ x: 0, y: 0, s: 1, r: 0, o: 1 });
function propRaw(it, k, t) {
  const base = it.xf[k];
  const kf = it.kf && it.kf[k];
  if (!kf || !kf.length) return base;
  const lt = t - it.start;
  if (lt <= kf[0].t) return kf[0].v;
  for (let i = 1; i < kf.length; i++) {
    if (lt <= kf[i].t) { const a = kf[i - 1], b = kf[i]; const p = (lt - a.t) / Math.max(1e-6, b.t - a.t); return lerp(a.v, b.v, EASE.io(p)); }
  }
  return kf[kf.length - 1].v;
}
// v1.40: Motion Tween — B.tween = { d, ease } on the cut between B and the clip right before it (same lane). Around the cut (d/2 before, d/2 after)
// position / scale / rotation / opacity glide from clip A's pose at its end to clip B's pose at its start, so no keyframes are needed.
const TW = { recs: [] };
function twPrev(B) {
  let best = null; for (const o of D.items) { if (o.track !== B.track || o.id === B.id || o.type === 'audio') continue; if (Math.abs(o.start + o.dur - B.start) <= .06 && o.start < B.start) { if (!best || o.start > best.start) best = o; } }
  return best;
}
function twRebuild() {
  const recs = [];
  for (const B of D.items) {
    if (!B.tween) continue; const A = twPrev(B); if (!A) continue;
    const half = Math.max(.05, Math.min(B.tween.d || .6, A.dur * 1.8, B.dur * 1.8) / 2), tc = B.start, pa = {}, pb = {};
    for (const k of ['x', 'y', 's', 'r', 'o']) { pa[k] = propRaw(A, k, A.start + A.dur); pb[k] = propRaw(B, k, B.start); }
    recs.push({ a: A.id, b: B.id, t0: tc - half, t1: tc + half, pa, pb, ease: EASE[B.tween.ease] ? B.tween.ease : 'io' });
  }
  TW.recs = recs;
}
function prop(it, k, t) {
  if (TW.recs.length) {
    for (const r of TW.recs) {
      if ((r.a === it.id || r.b === it.id) && t >= r.t0 && t <= r.t1 && k in r.pa) return lerp(r.pa[k], r.pb[k], EASE[r.ease]((t - r.t0) / (r.t1 - r.t0)));
    }
  }
  return propRaw(it, k, t);
}

// ---------- item factories ----------
function mkMedia(track, mediaId, start, inT, dur) {
  const m = MEDIA.get(mediaId);
  const isImg = m.type === 'image';
  return {
    id: uid(), track, type: isImg ? 'image' : 'video', mediaId, start, dur: dur ?? (isImg ? 3 : m.duration), in: inT || 0, speed: 1, vol: 1,
    xf: XF0(), kf: {}, fit: 'cover', fx: {}, mask: { type: 'none' }, transIn: null, kb: 'none',
  };
}
function mkAudio(track, mediaId, start, dur) {
  const m = MEDIA.get(mediaId);
  return { id: uid(), track, type: 'audio', mediaId, start, dur: dur ?? m.duration, in: 0, vol: track === 'A1' ? 0.35 : 0.8, fadeIn: 0.3, fadeOut: 0.6, duck: track === 'A1', loop: track === 'A1' };
}
function mkSticker(kind, start, dur, extra) {
  return Object.assign({ id: uid(), track: 'T3', type: 'sticker', kind, start, dur: dur || 2, size: 180, color: '#FFD60A', text: '', ay: .5, xf: XF0(), kf: {}, anim: { in: 'pop', out: 'fade', d: .25 } }, extra || {});
}

// ---------- text presets ----------
const FONT_STACK = '"Prompt","Noto Sans Lao","Noto Sans Thai","Noto Sans Lao Looped",sans-serif';
const FONT_COND = '"Anton","Bebas Neue","Prompt","Noto Sans Lao","Noto Sans Thai",sans-serif';
const FONT_SCRIPT = '"Yellowtail","Prompt","Noto Sans Lao","Noto Sans Thai",cursive';
const TEXT_STYLES = [
  { id: 'hl', label: 'ขาว + เหลือง (2 บรรทัด)', d: { size: 64, weight: 800, color: '#ffffff', color2: '#FFE14D', stroke: '#000000', strokeW: 9, box: 'none', bg: '', ay: .62, text: T('บรรทัดที่ 1\nบรรทัดที่ 2') } },
  { id: 'clean', label: 'ขาว ขอบดำ', d: { size: 60, weight: 800, color: '#ffffff', color2: '#ffffff', stroke: '#000000', strokeW: 9, box: 'none', bg: '', ay: .62, text: T('ข้อความ') } },
  { id: 'big', label: 'หัวข้อใหญ่ เหลือง', d: { size: 112, weight: 900, color: '#FFE14D', color2: '#ffffff', stroke: '#000000', strokeW: 14, box: 'none', bg: '', ay: .3, text: T('หัวข้อ') } },
  { id: 'box', label: 'กล่องดำ ตัวขาว', d: { size: 44, weight: 700, color: '#ffffff', color2: '#FFE14D', stroke: '', strokeW: 0, box: 'line', bg: '#000000d9', ay: .1, text: T('ข้อความในกล่อง') } },
  { id: 'boxred', label: 'กล่องดำ + แถบแดง', d: { size: 42, weight: 800, color: '#ffffff', color2: '#ffffff', stroke: '', strokeW: 0, box: 'line2', bg: '#000000d9', bg2: '#E02B3A', ay: .1, text: T('บรรทัดบน\nบรรทัดล่างแถบแดง') } },
  { id: 'pill', label: 'ป้ายเขียวมุมโค้ง', d: { size: 44, weight: 800, color: '#ffffff', color2: '#ffffff', stroke: '', strokeW: 0, box: 'block', bg: '#0E7A5F', ay: .22, text: T('ป้ายข้อความ') } },
  { id: 'promo', label: 'ป้ายโปรโมชันแดง', d: { size: 50, weight: 800, color: '#ffffff', color2: '#ffffff', stroke: '', strokeW: 0, box: 'block', bg: '#E0143C', ay: .2, text: T('โปรตอนนี้') } },
  { id: 'price', label: 'ราคา (เหลืองใหญ่)', d: { size: 70, weight: 800, color: '#ffffff', color2: '#FFE14D', stroke: '#000000', strokeW: 10, box: 'none', bg: '', ay: .72, text: T('ซื้อ 1 แถม 2\n390,000 กีบ') } },
  { id: 'blue', label: 'น้ำเงิน ขอบขาว', d: { size: 52, weight: 800, color: '#2B2BE0', color2: '#E02B3A', stroke: '#ffffff', strokeW: 9, box: 'none', bg: '', ay: .08, text: T('ข้อความสีน้ำเงิน') } },
  { id: 'plain', label: 'ขาว เงานุ่ม', d: { size: 52, weight: 700, color: '#ffffff', color2: '#FFE14D', stroke: '', strokeW: 0, box: 'none', bg: '', shadow: true, ay: .8, text: T('ข้อความทั่วไป') } },
  { id: 'sub', label: 'ซับไตเติล ขาว ขอบดำ', d: { size: 52, weight: 800, color: '#ffffff', color2: '#ffffff', stroke: '#000000', strokeW: 9, box: 'none', bg: '', ay: .78, text: T('ซับไตเติล') } },
  { id: 'subbox', label: 'ซับไตเติล กล่องดำ', d: { size: 44, weight: 700, color: '#ffffff', color2: '#ffffff', stroke: '', strokeW: 0, box: 'block', bg: '#000000b3', ay: .78, text: T('ซับไตเติล') } },
  { id: 'condGlow', label: 'ตัวใหญ่แคบ แสงเรือง ขาว', d: { font: FONT_COND, size: 150, weight: 800, color: '#ffffff', color2: '#ffffff', stroke: '', strokeW: 0, glow: '#ffffff', box: 'none', bg: '', ay: .42, text: T('หัวข้อใหญ่') } },
  { id: 'condOrange', label: 'ตัวใหญ่แคบ แสงเรือง ส้ม', d: { font: FONT_COND, size: 140, weight: 800, color: '#ffd3a8', color2: '#ffd3a8', stroke: '', strokeW: 0, glow: '#ff5a00', box: 'none', bg: '', ay: .4, text: T('หัวข้อใหญ่') } },
  { id: 'neonScript', label: 'ตัวเขียน นีออนเหลือง', d: { font: FONT_SCRIPT, size: 96, weight: 400, color: '#fff35c', color2: '#fff35c', stroke: '', strokeW: 0, glow: '#d6ff00', box: 'none', bg: '', ay: .74, text: T('ข้อความเน้น') } },
  { id: 'subGlow', label: 'ซับไตเติล แสงเรือง', d: { font: FONT_COND, size: 66, weight: 800, color: '#ffffff', color2: '#ffffff', stroke: '', strokeW: 0, glow: '#ff7a2f', box: 'none', bg: '', ay: .78, text: T('ซับไตเติล') } },
  { id: 'footer', label: 'ข้อความท้ายจอ (เล็ก)', d: { size: 30, weight: 600, color: '#ffffffd9', color2: '#ffffffd9', stroke: '', strokeW: 0, box: 'none', bg: '', shadow: true, ay: .965, text: T('ผลลัพธ์ที่ได้ขึ้นอยู่กับแต่ละบุคคล') } },
];
function mkText(styleId, text, start, dur, extra) {
  const st = TEXT_STYLES.find(s => s.id === styleId) || TEXT_STYLES[0];
  const it = {
    id: uid(), track: 'T1', type: 'text', style: st.id, start, dur: dur || 3, font: FONT_STACK, align: 'center',
    xf: XF0(), kf: {}, anim: { in: 'pop', out: 'fade', d: .25 }, reveal: 0, maxW: .88,
  };
  Object.assign(it, JSON.parse(JSON.stringify(st.d)));
  if (text != null) it.text = text;
  return Object.assign(it, extra || {});
}

// ---------- editing primitives ----------
function freeTrack(kind, start, dur, prefer) {
  const ids = TRACKS.filter(t => t.kind === kind).map(t => t.id);
  const order = prefer ? [prefer, ...ids.filter(i => i !== prefer)] : ids;
  for (const tr of order) {
    if (!D.items.some(i => i.track === tr && i.start < start + dur - 1e-3 && i.start + i.dur > start + 1e-3)) return tr;
  }
  if (kind !== 'audio') { const f = laneFreeFor(null, start, dur, 'V1'); if (f) return f; }   // v1.74: every layer of that kind is busy -> use any free layer
  return order[0];
}
function laneFree(tr, start, dur, exceptId) { return !D.items.some(i => i.id !== exceptId && i.track === tr && i.start < start + dur - 1e-3 && i.start + i.dur > start + 1e-3); }
function laneFreeFor(exceptId, start, dur, from, skipV1) {   // nearest free picture layer: first upward from `from`, then downward
  const lo = layerOrder(), i0 = Math.max(0, lo.indexOf(from)); const up = lo.slice(i0 + 1), down = lo.slice(0, i0).reverse();
  for (const tr of [...up, ...down]) { if (skipV1 !== false && tr === 'V1') continue; if (trSt(tr).lock) continue; if (laneFree(tr, start, dur, exceptId)) return tr; }
  return null;
}
function resolveOverlap(it) {   // v1.74: an item dropped/stretched onto another one on the same layer gets a layer of its own
  if (!it || LANE(it.track) !== 'visual' || it.track === 'V1') return false;
  if (laneFree(it.track, it.start, it.dur, it.id)) return false;
  const tr = laneFreeFor(it.id, it.start, it.dur, it.track); if (!tr) return false;
  it.track = tr; return true;
}
function addItem(it) { D.items.push(it); return it; }
function removeItem(id, ripple) {
  const it = getItem(id); if (!it) return;
  D.items = D.items.filter(i => i.id !== id);
  if (ripple) D.items.forEach(o => { if (o.track === it.track && o.start >= it.start + it.dur - 1e-3) o.start = Math.max(0, o.start - it.dur); });
}
function splitItem(id, t) {
  const it = getItem(id); if (!it) return null;
  const lt = t - it.start; if (lt < 0.05 || lt > it.dur - 0.05) return null;
  const b = JSON.parse(JSON.stringify(it)); b.id = uid();
  const sp = it.speed || 1;
  b.start = t; b.dur = it.dur - lt; if (it.in != null) b.in = it.in + lt * sp;
  it.dur = lt;
  b.transIn = null; b.tween = null; it.transOut = null;
  if (it.kf) { for (const k in it.kf) { b.kf[k] = it.kf[k].map(p => ({ t: p.t - lt, v: p.v })).filter(p => p.t >= 0 || true); } }
  D.items.push(b); return b;
}
function duplicateItem(id) {
  const it = getItem(id); if (!it) return null; const b = JSON.parse(JSON.stringify(it)); b.id = uid(); b.start = it.start + it.dur; D.items.push(b); return b;
}
// time mapping between a source-time of media and the timeline
function srcToTimeline(it, srcT) { return it.start + (srcT - (it.in || 0)) / (it.speed || 1); }
function timelineToSrc(it, t) { return (it.in || 0) + (t - it.start) * (it.speed || 1); }

// toast
function toast(msg, ms = 2600) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), ms);
}
