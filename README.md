# Kinoautomat

**An interactive film tool.**

Kinoautomat is a free, vibe-coded (I have a full statement on my AI use below), drag-and-drop tool for making interactive documentaries (iDocs), interactive films and full-motion-video (FMV) games. No code needed.

You lay scenes out on a map, link them with choices, and watch the real thing play in the preview as you work. Export gives you a folder that runs in any web browser, or a standalone app for Windows, Mac or Linux.

### Who it's for

Kinoautomat is made by an academic, for students, teachers and researchers in film, media and game studies. It's meant for the seminar room and the student project: quick to learn, free to use, and nothing to sign up for. Your films stay on your own computer.

It follows the tradition of authoring tools built inside universities for interactive digital narrative, such as Hartmut Koenitz's ASAPS: tools made so people can *make* interactive stories, not just study them. It isn't an AI tool. You shoot the footage and make the choices, and Kinoautomat helps you join them up.

### The name

Named after *Kinoautomat* (1967), Radúz Činčera's film shown at Expo 67 in Montreal, where the audience voted on what happened next. It's often called the first interactive film.

*Formerly called FMV Studio. Projects made with FMV Studio open in Kinoautomat as they are.*

## Download

To just use Kinoautomat, get the latest version from the [Releases page](https://github.com/cpmmckeown/Kinoautomat/releases).

Kinoautomat is free and isn't "signed" by Microsoft or Apple (that costs money every year), so both Windows and macOS will try to stop it the first time it's opened. This is normal, and you only have to get past it once.

### Windows

- **Kinoautomat Setup … .exe** installs it (no admin rights needed)
- **Kinoautomat … Portable.exe** runs without installing, handy on school computers

The first time, Windows shows **"Windows protected your PC"**. Click **More info**, then **Run anyway**.

### Mac

To open it the first time, first check your macOS version (Apple menu → **About This Mac**).

**macOS 15 (Sequoia) or newer.** Right-click → Open no longer works on these versions, so it has to be allowed in System Settings:

1. Drag **Kinoautomat** into your **Applications** folder and double-click it.
2. macOS says it can't be opened or that Apple couldn't check it. Click **Done** (not **Move to Bin**).
3. Open **System Settings** (Apple menu → System Settings) and click **Privacy & Security** in the sidebar.
4. Scroll right down to the **Security** section. There's a line saying **Kinoautomat** was blocked. Click **Open Anyway** next to it.
   (This line only appears for about an hour after step 2. If it isn't there, double-click Kinoautomat again, then come back.)
5. Type your Mac's password, or use Touch ID.
6. One last box appears: click **Open Anyway**.

From then on it opens like any other app.

**macOS 14 (Sonoma) or older.** In your Applications folder, hold **Control** and click **Kinoautomat** (or right-click it), choose **Open**, then click **Open** again in the box that appears.

**If macOS says the app "is damaged and can't be opened"**, it isn't really damaged: that's a stronger version of the same block, which sometimes happens with apps downloaded in a browser. Open **Terminal** (in Applications → Utilities), paste this line and press Return:

```bash
xattr -dr com.apple.quarantine "/Applications/Kinoautomat.app"
```

Then open Kinoautomat normally.

## A sample game

[The Last Keeper](https://kinoautomat.app/#demo) is a short lighthouse mystery that uses seven of the eight scene types (all but panels). The download has a version to play in a browser, and the project to open in Kinoautomat and take apart.

## Running it from the code

```bash
npm install
npm start
```

## Building the app people actually use

Students don't need Node.js: they get a normal app. GitHub builds it for Mac, Windows and Linux (`.github/workflows/release.yml`), so no particular computer is needed. To make a release:

```bash
npm version patch
```

```bash
git push --follow-tags
```

The first counts the version up (0.1.5 → 0.1.6), commits that and tags it `v0.1.6`; use `npm version minor` for a bigger step. Pushing the tag starts the builds, which take about ten minutes (watch them in the repo's Actions tab). They land in a **draft** release on the Releases page: check it, write what's new, and press Publish. The download and first-opening instructions are already in it (edit them in `.github/release-notes.md`). To try a build without releasing, open Actions → "Build and release" → "Run workflow"; the files appear under Artifacts on that run's page.

A release has:

- `Kinoautomat-<version>-arm64.dmg` and `…-x64.dmg`: Mac, for Apple Silicon (M1 or later) and older Intel Macs
- `Kinoautomat Setup <version>.exe`: a Windows installer (installs for the current user, no admin rights needed)
- `Kinoautomat <version> Portable.exe`: a single file that runs without installing, handy on locked-down school machines
- `.AppImage` and `.deb` for Linux

To build on your own computer instead, `npm run build` makes the version for that system in `dist/`. The start window shows which version is running (**Projects** in the top bar, or File → Start Window, brings it back). The app icon is `build/icon.png` (1024×1024); electron-builder makes the Windows, Mac and Linux icons from it. None of the builds are code-signed yet, so Windows SmartScreen and macOS Gatekeeper will warn the first time they're opened.

## How it fits together

```
Editor (Electron app)  ──writes──▶  game.json  ◀──reads──  Runtime (plain JS player)
```

- **A project is a folder**: `game.json` (the whole game) plus `media/` (every video, image and sound). Files you add are copied into `media/`, so a project folder can be moved or handed in as-is.
- **The runtime** (`runtime/`) plays a `game.json`. It has no dependencies and knows nothing about the editor. The editor's preview is this same player in an iframe, so preview and export can't drift apart.
- **Export** copies the runtime, the game data and the media the game actually uses into one folder. Open its `index.html` to play, or zip it for itch.io.

```
main.js            Electron main process: project folders, media import, export
preload.js         The bridge between the editor and main.js
runtime/
  player.js        The game player (one renderer per scene type)
  player.css
  index.html       Shell for exported games
  preview.html     Shell for the editor's live preview
editor/
  index.html
  css/editor.css
  js/store.js      The open project: data model, undo history, autosave
  js/graph.js      The story map (canvas)
  js/stage.js      Arranging a point-and-click scene's hotspots, a puzzle's slots or a panels scene's moments
  js/inspector.js  The form for the selected scene / project settings
  js/preview.js    Keeps the preview iframe in step with the store
  js/look.js       The Look workspace: fonts, colours and sizes of the game's interface
  js/checker.js    The project check: problems across the whole game
  js/app.js        Welcome screen, top bar, shortcuts, export
scripts/           Smoke tests: boot the app against a project, click through it, screenshot it
```

## Adding a scene type

Each scene type is three things:

1. **Schema** — its fields, in `emptyScene()` in `editor/js/store.js`
2. **Renderer** — how it plays, in `runtime/player.js`
3. **Form** — how it's edited, in `editor/js/inspector.js`

Eight types so far:

- `video`: a video or image with choices, an optional countdown, music and variables. Choices can act straight away or wait for the clip to finish.
- `closeup`: a picture (or several, for things that open or turn over) looked at closely, with an optional magnifying glass. It opens over the scene the player is in rather than replacing it.
- `deduction` (shown as "Questions"): a run of questions over a background. Answers can be remembered in variables and the right ones counted, with an optional "are you sure?" step.
- `logic`: never seen by the player. Checks conditions in order and sends them on to the first scene that matches, or an "otherwise" scene.
- `gallery` (shown as "Video wall"): several clips at once, as a centred menu of tiles or a grid filling the screen (tiles can span cells). Tiles sit dimmed until pointed at, then light up, zoom and play; clicking one runs its actions.
- `hotspots`: a point-and-click scene. A background with hotspots (pictures, short videos or invisible areas) laid over it, arranged on the stage (`editor/js/stage.js`). A video hotspot plays silently, looping or once. Ticking "Just scenery" makes a hotspot part of the background (a spinning fan): no glow, and clicks pass through it. Hover glows follow a picture's see-through edges, so animated WebP, GIF and .webm with a see-through background glow round their shape; an .mp4 can't be see-through, so it can have an outline picture that fades in, glowing, instead.
- `puzzle`: a board with slots that items go in. Like a close-up, it opens over the scene the player is in. The player picks a piece from their inventory and clicks its slot; clicking a filled slot takes it back. When every slot holds its item it's solved, and its "when solved" actions run once. If "the order matters", the slots must be filled first to last: pieces put in later are drawn on top, and each slot can have a full-size "in place" picture, so overlapping pieces (sticks across a pentagram) look right. Slots are arranged on the stage like hotspots, and are kept in the scene's `hotspots` list. Placed pieces are saved with the game.
- `panels`: several boxes of video, pictures and words over a background, for split screens, picture in picture and moving layouts. The boxes are `scene.panels`; `scene.moments` say where each one is, one moment after another, and panels glide between them (or fade, grow or slide in and out). A moment comes after some seconds, on a click, when a panel's video ends, when a conversation is over, or when something becomes true, and runs its own actions as it arrives: start a conversation, play a sound, go to a scene, jump to another moment. Panels can be clicked too. Moments are arranged one at a time on the stage, by hand or from a ready-made layout, and panels snap to the screen and each other. Videos that appear together wait for each other and start together, but aren't kept locked frame for frame after that. Choices appear at the last moment.

Things happen through **actions** (go to a scene, give or take an item, show a message, have a conversation, change a variable, play a sound, show a close-up's next picture, and "if… otherwise…" which holds two more lists of actions) and are gated by **conditions** (a variable's value, or whether an item is carried or has been picked up). Both are plain data in `game.json`; the shapes are documented in `editor/js/store.js`.

## Variables in text

Writing that players read can show a variable's value: `There are {days left} days left` becomes "There are 3 days left". This works in conversation lines, messages, choice buttons, questions, video wall labels, panel words and item descriptions. The `{x}` button on those boxes puts a variable in at the cursor. Capitals and spaces at the ends of the name don't matter; yes/no variables show as "yes" or "no", and numbers are rounded to two decimal places. Anything in curly brackets that isn't a variable's name is shown as it's written, and Check points it out. Renaming a variable changes the text that shows it.

The text is filled in by the player (`_fill` in `runtime/player.js`) when it appears, so `game.json` keeps the names. Panel words already on screen change as soon as the variable does. To say different things depending on a value, use two lines (or choices) with "Only show if…" rather than anything inside the brackets.

## Conversations

People can talk over a video or point-and-click scene (**Conversation**, in the scene's form), or when something is clicked, used or solved (the action **Have a conversation**). Each character has a name, a portrait, a colour for their name and a usual place for their box; a single line can have its own portrait, recorded voice, place or condition. Conversations can be written line by line, or as a script that can be pasted in:

```
Anna: Did you hear that?
Ben: Hear what?
The lights go out.
```

A line with no name is the narrator's. Names it hasn't met become new characters.

The player clicks (or presses Space or Enter) to finish the line being typed, then to move on. A scene's choices, and going on to another scene when its video ends, wait until the conversation is over. So do any actions listed after "Have a conversation". How the box looks, and how fast words are typed, is under Look.

In `game.json`, the people are in `game.characters`, a scene's own conversation is `scene.dialogue`, and an action's lines are in `action.lines`.

## Roadmap

1. ✅ Story map, video scenes, live preview, export
2. ✅ Point-and-click scenes (hotspots) and an inventory
3. ✅ Close-ups (magnifier, documents that open), "using items here" rules, scene transitions
4. ✅ Questions (deduction) scenes, logic scenes, "if… otherwise…" actions
5. Classroom guard rails: ✅ project check, templates
6. Puzzles: ✅ slots, order, overlapping pieces (stage 1) · jigsaw grid that cuts a picture into pieces, rotating pieces, drag to move, easy/hard (stage 2) · sounds and a glow when solved (stage 3)
7. Scenes made of several moving parts:
   - ✅ Characters and conversations (stage 1)
   - ✅ Panels scenes: split screens and boxes that move from moment to moment (stage 2)
   - ✅ Variables shown in any text players read
   - ✅ A frame that stays on screen from scene to scene, with the inventory button in it (stage 3). Still to come: the scene shrinking into a window drawn in the frame (hotspots included), a scene adding pieces of its own, more than one frame per game, and more clickable pieces such as a map or notebook
   - custom scene types written in code, if people still hit limits (stage 4)

## The frame

What stays on screen during play: a title, the scene's name, a day counter, a score, objectives, the inventory button. It's made once, under Look → Frame, from words and pictures dragged into place on the preview (they snap to the screen's edges, middle and safe margin, and to each other; Alt places them freely). Every new game starts without one, for a pure film.

- It's stored in `game.frame`: `pieces` (words or pictures, each with a position on the 1920 × 1080 screen, a box style and an optional "only show if…") and `fade`.
- Words can show variables and `{scene}`, the scene's "name players see" (`scene.title`, or its own name if that's empty), so a frame can say "`{scene}` · Day `{day}`". They change as soon as the variable does.
- It's on in every scene unless the scene switches it off. A scene can hide a piece or give it its own words (`scene.frame = { off, changes: { piece id: { hide, text } } }`); only those changes are saved, so changes made in Look still reach every scene. Close-ups and puzzles show the frame of the scene they open over.
- It sits over the scene and its transitions, so it stays put when the scene changes (or, if the Maker picks it, fades out and in with the scene). Choices, conversations, close-ups, the inventory and menus go over it, and clicks pass through it.
- The inventory button can go in a corner, as before, or anywhere: drag it in Look → Frame (`game.inventory.corner = 'frame'` and `place`). Any scene can show it with "Show the inventory button" (`scene.showInventory`); point-and-click scenes, close-ups and puzzles show it unless it's switched off, as before.

## Subtitles

Each video scene can take an `.srt` or `.vtt` file (under On screen, or drop it onto the scene on the map). The editor reads it into the project (`scene.subtitles.cues`), so exports carry the lines inside `game.js` and nothing extra has to load; after editing the file, press Reload. How subtitles look is under Look. In exported games the pause menu (Esc) switches them on and off, and that choice is remembered.

## The look of a game

**Look** (top bar) opens a workspace over the map. On the left, the real player shows one part of the interface at a time (choices and the countdown, questions, messages, conversations, the inventory, close-ups, the menu, subtitles, and the frame, which is arranged there by dragging), with example text over a still from the game; on the right are that part's settings. Start from a ready-made look (Clean documentary, Noir, Retro pixel, Parchment, Neon) or change anything by hand: fonts, colours, see-through, borders, shadows, roundness, sizes and positions. It's all stored in `game.theme`, and undo works as everywhere else.

Under the hood it's plain CSS: `runtime/player.css` styles everything, and each setting is a CSS variable (`--fmv-btn-radius`, `--fmv-say-bg` and so on) that `player.js` sets from the theme.

Fonts come three ways:

- **Built in** (Inter, Playfair Display, Cinzel and others): ship inside every export, always look the same.
- **Computer fonts** (Arial, Georgia, Courier New, Impact, Comic Sans and others): already on most Windows and Mac computers, so nothing is packed. Each lists look-alikes and then a general kind (serif, sans-serif, monospace), so a phone or Linux machine without it shows something close.
- **Your own font file** (.ttf, .otf, .woff, .woff2): copied into the project, and packed into the export (see below). If it ever fails to load, a plain font is used. Only use fonts you're allowed to share.

The menu title can have its own font, and subtitles can use the game's font or stay in a plain, readable one.

## Exporting games

**Export game** offers two versions; the project itself is untouched either way.

- **For the web**: `<title> (web)/`, with `index.html`, the player, `game.js` (the game data), only the media the game uses, and the built-in fonts it uses (from `runtime/fonts/`, with their licences, so no internet is needed). A Maker's own font file is packed inside `game.js` itself, so it can't be left behind when the folder is uploaded, and no browser can refuse to load it from disk.
- **As a Windows / Mac / Linux app**: Kinoautomat copies its own Electron runtime, puts the web version inside it with the small shell in `desktop/`, and stamps on the game's name and icon (Windows uses `rcedit`; a Mac app gets an `.icns`, an edited `Info.plist` and an ad-hoc `codesign`). It always makes an app for the kind of computer Kinoautomat is running on.

Games exported as apps aren't signed either, so their players meet the same warning the first time. Point them at the [Download](#download) instructions above (they work the same for any app, with the game's name in place of Kinoautomat).

Both versions save the player's progress (`localStorage`, one save per game id), offer Continue / New game when reopened, and open a pause menu on Esc.

Also in: hover and click sounds (project-wide, with per-hotspot overrides) and music ducking. Ducking listens to the clip through Web Audio where that works (a web server, or inside Electron); a game opened straight from a folder in a browser falls back to keeping the music down while any clip with sound plays, because browsers give Web Audio silence from `file://`.


## Project History and AI use transparency

This started out as custom interface for Twine that I worked on for about 4 years, predating the popularity of AI coding agents. I published a conference paper on my initial draft of the project at the 2026 DiGRA conference in Ireland. I was a moderately skilled JS enthusiast (I honestly have forgotten most of my coding knowledge in the time since AI coding agents) and had developed a working prototype. That prototype is long since lost but I know it would probably have taken me another 4 years to get anywhere close to usable.  

I turned to using ChatGPT then eventually Claude to develop new code using my own initial draft as an underlying skeleton. 
There are lets of positives to this: the app now works, it's entirely free, it can be used without hesitation in other LLMs as a starting point with ease.
The major downside is that I can't profess to knowing how to app works. As such, please do be cautious while using it though I have checked for possibile vulnerabilities it might introduce many times and can't think of many.

So, in all, let's work on this together and make it great. 
