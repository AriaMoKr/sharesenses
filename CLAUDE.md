# CLAUDE.md

Guidance for Claude Code in this repository.

## What this is

Share Senses, a telepresence test page: a tablet or phone sends its camera and sound, and a Quest 3 shows them on a
screen in the direction the camera points. Or two Quest 3s see through each other, in depth (three.js 0.186, plain ES modules, no bundler or build step). `README.md` covers
running it on the devices, using it, what the numbers mean and what has been measured. `public/` is the
whole site. It uses AriaMoKr/layersharedsession to connect and AriaMoKr/common for its tools, as the
Hallway's sites do.

## Commands

```bash
npm install   # postinstall: common's vendor copy, what vendor.json lists into public/vendor/ (gitignored)
npm start     # common's dev server on http://127.0.0.1:8097/ (for a device: adb reverse tcp:8097 tcp:8097)
npm run https # tools/serve-https.mjs: the same, and https on 8497 for the home network, with tools/cert.mjs's certificate
npm run partner -- <code>  # tools/partner.mjs: this computer stands in for the second of two headsets, and sends back what it gets
npm test      # node --test "test/*.test.js"
npm run e2e   # tools/e2e.mjs: both devices in one headless Chrome, over a relay of its own. Its parts
              # run up to four at once, each in a Chrome of its own; npm run e2e -- pin swing for some
```

## Layout

- `main.js`: the first page. The role (`?as=camera|viewer|both`) and the code (`?room=`) go in the address,
  then the role's module is imported, so the camera never loads three.
- `link.js`: joins through the layer's `joinSession`, then asks Trystero's `joinRoom` for the same
  room, which gives the one already joined, to send streams. The layer has no video of its own.
  `APP_ID` is this site's own, so a code shared with the Hallway's sites can't lead to a camera.
  `QuickConnection` goes in as Trystero's `rtcPolyfill` option, for `sdp.js`'s starting rate, and so that two can begin
  at the same moment. `leave` sees to it that a page can come back at once.
- `camera-page.js`: the camera, the microphone, who may watch, what goes to whom, and each sender's rate and codec.
- `ways.js`, pure: what each side wants of the other's picture and sound, and how the pages say what goes each way.
- In 3D, on the tablet: `depth-camera.js` (Chrome's AR session: the picture as a video track, and with each
  one the depth and the camera's place). `depth.js`, pure: the depth as a grid, its edges sharpened, and packed.
  `steady.js`, pure: evens out what the depth wavers by. `strip.js`: the number written into each picture, and
  how to read it, for both ends' shaders.
- In 3D, on the headset: `relief.js` (the picture laid over its depth, by the graphics chip), `edges.js` (where
  things end in it, worked out by the chip for each picture) and `stage.js`,
  pure (where the scene stands around you, and when it takes you along). `depth-worker.js` unpacks the depth
  off the page's thread. `aside.js`: small pictures worked out on the side, for `relief.js` and `glance.js`.
- `viewer-page.js`: the headset: asking the camera, the scene, VR and AR, the sound both ways.
- Two headsets that see through each other: `both.js` opens `viewer-page.js` and `camera-page.js` on one page, by one
  link that stays while the cameras come and go. It does for every headset: one that watches a tablet has its own left
  camera at hand (`one` in camera-page.js, `openPairCamera({ one })`), for whoever holds the tablet. `their-view.js`, on
  the tablet: asks for that, and shows it. `pair-camera.js` (both front cameras, kept in step, sent as one picture
  twice as wide), `pair.js`, pure: which two they are, what makes a pair, when each eye may have its own. The headset's
  page has its own cameras as `mine` (`Mine` in camera-page.js), for its menu, and tells them which way its wearer faces.
- Pointing in another headset's picture: `hands.js` tells which hand does, `pointing.js` finds what it means and sends it.
  `matching.js`: the graphics chip compares the two pictures all along the ray's way across them. `point.js`, pure: that
  way, the distances along it that fit best and fit each other, where the ray meets something, and where that is in the
  other one's room. `marks.js`: the ring you see, and the marks and the arrow they do.
- `menu.js` (the menu in VR, on common's `Panel`, and bare hands' small button for it) and `hands.js`
  (rays, buttons, gestures and sticks; pinning and dragging the picture). `viewer-page.js` gives the menu
  what to show (`showMenu`) and what its buttons do, by pressing the page's own switches where it has them.
- `screen.js` (the screen's place and size), `feed.js` (the video, its texture, its delay and when each
  frame was taken), `glance.js` (the picture's brightness along its sides, for `timing.js`), `label.js`
  (words in space): three.
- `turns.js`, pure: which way the camera points. `pointing` (a deviceorientation event to a quaternion),
  `createTurns` (where it pointed at a time, from readings by the camera's clock), `createAim` (the
  screen's own direction, lined up with it, or locked before you, and then perhaps coming along with you). `timing.js`, pure: how much earlier frames were taken than
  they say, found by laying the picture's sliding over the sensor's turning.
- `pin.js`, pure: which spot a pointer means, how a screen stands so that it faces you with the point you
  hold at your ray (`stand`), and where a pinned one goes when the headset recentres (`jumped`, `carry`).
- Pure, and tested in Node: `optics.js` (lens to angles to screen size), `lens.js` (which lens a camera
  has: entered here before, else `DEVICES`, else a guess), `numbers.js` (getStats to words),
  `cameras.js` (choices and constraints), `code.js`, `allowed.js` (who was allowed before), `choices.js`
  (yes or no, remembered), `sdp.js`.
- `tools/cert.mjs` makes this computer's certificates in `~/.telep`, never in the project: an authority
  limited by name constraints, and the server's, renewed when the address changes or it nears its end.
  Its tests need openssl, and are skipped without it.
- Messages on the layer's `watch` channel: a viewer sends `{ key, eyes, picture, sound }` (`eyes`: it has a camera to see
  through; `picture`, `sound`: false for what it doesn't want, sent again when that changes), and
  `{ key, done }` when it has seen enough; so does a tablet to a headset. A camera answers
  `{ state: 'asking'|'allowed'|'refused', mm, front, on, sound, deep, placed, pair, points, room }` (`on`, `sound`: its camera is
  on, its microphone is; `deep`: it sends in 3D;
  `placed`: AR knows where the tablet is; `pair`: the picture is one for each eye, side by side; `points`: false while a
  headset doesn't know which way it looks, as out of VR; `room`: its wearer sees their own, and so what is marked there). Streams carry `{ kind: 'picture'|'sound'|'voice' }`. On the `turn` channel, 40
  bytes for each reading of the motion sensor: the camera's time and a quaternion. On the `depth` channel, one
  message for each picture in 3D: `depth.js`'s `Taken`. On `point`, 40 bytes from who watches: the time by the clock of
  who is watched, a place by their cameras, and whether it's still held.
- `tools/made-up-ar.js`: Chrome's AR for the e2e, in a room that is known exactly. `tools/made-up-quest.js`: a Quest's
  cameras, likewise; `furnished`, everything has a grain, and `hit` tells where a ray ends. `tools/echo.js`: a headset that sends back what it gets, for the e2e and `tools/partner.mjs`.
- `.github/workflows/pages.yml` (through common's workflow) and `.gitlab-ci.yml` publish `public/` with every push to `main`,
  on GitHub Pages and on GitLab Pages: a push to either puts the page online there. The repository is public on GitHub and
  private on GitLab.
- `docs/`: the README's sketches. GitHub and GitLab show them as images, so each has its own card, its own colours for
  light and dark, and drawn arrowheads, and loads nothing (tested). `social.svg` is no such sketch: `tools/preview.mjs`
  makes `public/social.jpg` of it, for link previews and for the repository's social preview, which is uploaded by hand.

## Worth knowing

- **Nothing may be sent before Allow, or after it's taken back.** In camera-page.js only `send()`
  sends streams, for viewers whose state is `allowed`; `tellTurn` and `tellDepth` go to `seeing()`, those of them that want the picture. Sending takes a moment, so `send()` looks again afterwards
  (`v.sent` is another array once the device was sent away). The e2e checks both, also for two quick
  taps. Turning a device down also forgets that it was allowed.
- **A Quest's browser gives a page the avatar's camera**, unless it asks for `facingMode: { exact: 'environment' }` and
  "Headset cameras" is allowed. Then "camera 1" is the left one, though it's listed after "camera 2": go by the number. With
  the two swapped, near and far are reversed, which looks odd rather than wrong.
- Both cameras run at 60 a second and a page gets every second picture, so the two streams are of the same moments or
  half a beat apart, and a lost picture changes that. Their timestamps share a clock. `pair-camera.js` opens the right one
  anew until they match.
- **Don't show two cameras in `<video>`s on the page:** it crashed the tab in Chrome 158. The headset's page shows its
  wearer what is sent in a small canvas.
- In a picture for each eye, each eye's plane is centred before that eye (`screen.split`), so that what is far away is far
  away. Pinned, both planes are where the picture is. `sizeOf()` is the size of one of the two, not of the video.
- How far a Quest's cameras look down (`LOOKS_DOWN`, 11°) and where they sit (`USUAL_POSE`) wasn't read from one, but with it
  the marks were right on things 2.3 m away (2026-12-29), where a degree is 4 cm. `adb shell dumpsys media.camera` would
  tell exactly, by `android.lens.poseRotation` and `poseTranslation`; or the browser, by a track's `lensRotation` and
  `lensTranslation`, which `poseOf` takes if they're there and can be right.
- **What is pointed at is told by the cameras that saw it, at a time by their own clock** (`takenThere`), and the headset looks
  up where its head was then (`trail`). Told as a direction in the room, it would be off by what the head did since.
- **The ray meets a thing where it comes to be as far off as what is seen there**, and smoothly. Where that jumps, the ray goes
  behind the thing's edge, and may come out again. Beside such an edge one camera sees what the other doesn't, so the
  distances there are made up; hence `fits`. To change any of this, bench it on many spots, not on a few.
- What the pointer means is known some frames after it was looked for; the ring goes along the ray meanwhile, by the last distance.
- In one's own room the picture's planes are `glass`, to show the room while something is marked: set once for a session, as
  it's another program for the chip.
- After **Stop camera** the old session takes a moment to leave, and a headset may still ask in it.
  `join()`'s listeners ignore that (`over()`); noted, it was taken for served after a restart.
- **The screen turns only with a new frame**, to where the camera pointed when that frame was taken. Then
  what is in the picture stays where it really is. Turned between frames, or by the sensor's latest word,
  the picture swims. `captureTime` alone won't do: it leaves out the camera's own delay, and is off by a
  constant of tens of ms. `timing.js` finds the sum. The e2e's `swing()` measures it with a made-up
  camera; change nothing in this chain without it.
- **Locked** (`createAim`'s `lock`), the picture stays before you but for 4.6° (`LEASH`): it goes with the camera at first and
  glides back, so what trembles is the picture's place and not what is in it. That goes by the same timing as unlocked. In 3D
  `stage.turn` turns the scene about the camera by the same, so the shader doesn't know of it: the page learns the camera's
  place a frame or two late, but the way the scene is turned changes smoothly.
- **To stay in front of you, it isn't tied to your head** (`come`): then you could never look at its edges. It stays while you
  look at it (`reach()`), and else glides after you: up as soon as aside, but not down for a glance (`GLANCE`). With the wide
  margin for looking down used both ways, you looked over its top edge at nothing. Not while the menu is open, which hangs lower and is looked at by itself.
- **What someone doesn't want, or what is off here, is held back and not taken back** (`flow`): the sender's `active` is
  false, so nothing is coded or sent, and it's back within 0.2 s. Taking the stream back would have to be agreed on each
  time, and adds lines to the SDP that stay. A track that is only disabled goes on sending silence. Its turns and depths go
  to `seeing()` only.
- **Only the first picture on a connection is told at what rate to begin** (`QuickConnection`). Told again for the next one,
  Chrome forgets what the connection has come to carry: on the Quest, the cameras off and on again meant two minutes at a
  third of the data and up. That shows only with a sound beside the picture; two bare connections without one don't do it.
- **Two that send at the same moment** (`addTrack` in link.js) must number the packets' headers alike, or Chrome 158 refuses
  the other's offer after a rollback ("RTP extension ID reassignment not supported"), and Trystero begins anew, for the same
  to happen. The numbers go by the first kind of track, so there's always a place for a sound before a picture.
- **`setParameters` is all or nothing**, and now and then Chrome refuses H265 though it had agreed on it. `tune` then does
  without it. Before, "send nothing" was refused along with it, and what was turned off went on.
- With two headsets, the cameras and the voice are on or off each by itself. The ticks `my-picture` and `my-voice` say
  what is to be sent, and `link` is set once something was started. In VR, `press()` starts the one alone, whatever was
  ticked. The other side drops the last picture when the cameras go off, or it would hang there while they talk on.
- From VR to one's own room there's no way but leaving, as WebXR has a session for each. So with the picture off, the
  page offers only the room.
- **A headset's camera starts only by its wearer's own Allow, each time.** So with `one`, nobody is let in for having been
  allowed before, and the camera goes off with the last one who saw through it (`enough()`).
- **In 3D a picture must be laid over its own depth and place**, and Chrome doesn't say which of the camera's
  pictures it shows. So each has its number written into it, and the shader reads it and looks the rest up:
  no timing, no reading back. The page itself learns the number a frame or two later (`relief.seen`), which is
  good enough for where the scene stands. The numbers go round every 256, so rows ahead are struck out.
- **Either can be there first**, the picture or what goes with it. `relief.js` keeps the last 8 pictures and shows
  the newest complete one. Laid over the newest depth instead, the scene jumped by up to 14°. What is on show
  keeps its slot, its layer and its row, since the video can stand still while the rest goes on.
- ARCore's depth differs a little with each picture. `steady.js` weighs each distance against what was known of
  the same place, seen from where the camera is now; more patience there, and what moves trails its edges.
  With nothing new, Chrome gives the last map again: it belongs to where the tablet was then.
- **At rest ARCore gives no depth at all**, as it goes by how things shift. So the tablet goes on with the last
  one while it's about there (`ABOUT`), and sends it again every second while it's in the very place (`HERE`),
  for a headset that has come since. `relief.js` lays pictures without their own over the last, by the same rule.
- A page that isn't on the screen gets no camera (NotAllowedError, as if it weren't allowed). Another app in
  front ends AR, a moment before the page counts as off the screen, so waiting for that isn't enough: back on
  the screen without a live camera, the page asks for it again.
- AR and `getUserMedia` can't both have the camera: `toDepth()` and `toCamera()` let the one go first, and wait
  a moment. AR may only be started within some 5 s of a tap.
- Asked for depth that wasn't granted, `getDepthInformation` throws. ARCore's depth is smoothed over edges;
  `sharpened` undoes that, or things would trail skirts.
- **By a step in the depth there are two surfaces**, the near thing's and that of what is behind, each going on past
  the step. The depth only says where to look; the picture's colours say where the near one ends (`edges.js`).
  Only corners by no step have the depth's own value, so that what is drawn beside them joins on.
- The scene's outlines are smoothed by `alphaToCoverage`. Don't give its material blending as well: on an NVIDIA chip
  under Windows, adding up only the alpha mixed samples of neighbours, seen as hairlines along the cells.
- A message of up to 16 kB goes out at once; Trystero first asks the other side about a larger one. So a
  depth that would be larger is packed in coarser steps.
- **A page that has left says nothing more at the relays** (`leave` in link.js). For Trystero 0.26 it's still in the room for a
  tenth of a second: as the others hang up, it looked for them anew, and with a relay 10 to 45 ms away it agreed on a
  connection just before it was gone. They wait 23 s for that one, deaf to the page when it's back, which soon calls only once a
  minute. So after Stop and Start within 2 s, the headset mostly didn't find the camera again within 50 s. Now it takes half a
  second. The e2e's own relay answers at once, which hid it; `devices` puts it 25 ms away. Trystero 0.27 counts a room as left
  from the first moment.
- What `timing.js` learned holds only for the clock it was learned by. In the first second or two Chrome
  gives no `captureTime`, and `feed.js` goes by the frame's arrival, which is some 70 ms off from it.
  `feed.clock` says which it is, and `look()` starts over when it changes. Each answer comes with its
  standard error, from how sharp the fit is and how noisy; a rule of thumb here threw most good ones away.
- **The headset gives bare hands only to a page that asks for `hand-tracking`.** A hand has a gamepad
  too, but its buttons are gestures: 4 is the menu's (a pinch with the palm up), not A.
- A `reset` of the reference space (recentring) doesn't say how far it moved: Chrome gives no `transform`.
  So a pinned picture goes by the head, which can't have jumped itself.
- While it's pinned, the words, the numbers and the small Menu button hang on the picture (`hang()`).
- An error thrown in the animation loop stops the drawing for good, in VR too. `look()` is guarded.
- Each sending is a new `MediaStream`: Trystero takes one it has carried before for the one already
  there, so a device stopped and allowed again at once would get nothing.
- The picture and the sound are separate streams on purpose: in one, Chrome delays the picture to keep
  it in step with the sound.
- `tune()` runs every second, because a codec can be chosen only once both browsers have agreed on
  their list, and it changes nothing when all is as wanted.
- A phone or tablet opens one camera at a time: `changeCamera()` stops the old one first, and the
  changes queue.
- The delay is `requestVideoFrameCallback`'s `captureTime`. To check it, draw the time into the
  picture. Two traps: a busy scene at a low rate garbles the drawing, so give every bit its opposite
  as a check, and copy the strip out of the frame once per reading, not once per bit.
- A browser doesn't say how wide a camera sees. `lens.js` knows the Tab S7 from `adb shell dumpsys
  media.camera`: a lens is focal length × 43.27 / the sensor's diagonal. That is truer in the middle
  than a spec sheet's figure, which goes by the corner-to-corner angle an ultrawide stretches.
- A tab behind another gets no animation frames, so the e2e gives each device a window of its own.
- `globalThis.telepTest` is the e2e's way in: its `config` goes to Trystero, and the pages put their
  parts on it. It's never set otherwise.
- The project was called `telep` at first, and inside it still is: the keys in the browsers' storage, `APP_ID`, `~/.telep`
  and `/telep-ca.crt`. Under other names, devices would forget their choices and whom they allowed, and would have to be told
  the certificate again.
- Client addresses stay relative (tested), so the site can live in a folder, as on GitLab Pages.
