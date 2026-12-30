# Share Senses

See and hear from somewhere else. A tablet or phone stands where you want to be, or is carried about
there, and sends its camera and sound. A Quest 3 shows the picture life-size in the direction the
camera points, in VR or over your own room, and can talk back. From a tablet with Google's AR it can
come [in 3D](#in-3d), and two Quests can [see through each other](#two-headsets). It's a test bench:
it says how late the picture is, how sharp it is and what holds it back.

It is a static site, run peer to peer over WebRTC. The devices find each other as the shared sessions
of the Hallway's sites do, through [layersharedsession](https://github.com/AriaMoKr/layersharedsession)
and public Nostr relays, so there is no server to run. The picture and sound go straight between the
devices.

First tried on a Galaxy Tab S7 and a Quest 3 on 2026-12-27: see [What we've found](#what-weve-found).

## Trying it

The page is online, and needs nothing installed: <https://ariamokr.github.io/sharesenses/>. To begin with, have both
devices on the same Wi-Fi.

1. **On the tablet**, open it in Chrome, choose **This is the camera**, then **Start camera**. It shows a code.
2. **On the Quest**, open the same address in its browser, enter the code, and choose **This is the
   headset**. The browser remembers the code for next time.
3. **On the tablet**, tap **Allow**. It is asked once for each headset.
4. **On the Quest**, choose **Enter VR**, or **Show it in my room**. [In the headset](#in-the-headset) tells what the
   buttons do.

Keep the two in different rooms, or turn the sound off: side by side, you hear yourself late.

A Quest 3 and a Tab S7 have run it, and it worked (2026-12-29, from [the same page on GitLab](#how-it-gets-online)). They
can be in different places, too, as far as [their networks let them](#limits). To run it from a computer of your own instead, see
[Running it yourself](#running-it-yourself).

## Ways to use it

Green is the other place, grey is yours, and orange marks the tablet and the Quest. The waves are sound.

**A window into another room.** The tablet stands at eye height in front of someone, and they sit across from
you, life-size. With **Talk back** on, you can talk both ways, and the tablet can show them
[what your headset sees](#what-the-headset-sees-on-the-tablet).

![Someone sits at a table and talks to the tablet. You sit at your own table with the Quest on, see them across from you, and answer.](docs/window.svg)

**Carried along.** Someone walks about with the tablet, and its picture hangs where the tablet points
([how](#following-you-and-the-camera)), so you turn as they turn. With **Locked view** on, it stays in front of you
instead, and you needn't turn your head. That could take someone who has to stay in bed along, here from the house
to the tree.

![Someone turns the tablet from a house to a tree. You lie in a hospital bed with its head raised and the Quest on. In the picture in front of you, the house leaves as the tree comes in.](docs/carried.svg)

**Leaning in.** [In 3D](#in-3d), things stand before you at their real size, and you can get closer to them.

![The tablet stands before a plant and a cup on a table. You see them in front of you, and lean forward in your chair to look at the plant from close up.](docs/lean-in.svg)

**Helping from afar.** [Pinned to your table](#pinned-to-a-spot), a scene in 3D is a small model that you can walk
round. You hear the work, and they hear your tips from the tablet beside them.

![Someone hammers at a workbench. A small model of that stands on your own table, and you tell them what to do.](docs/helping.svg)

**Through each other's eyes.** [Two Quest 3s](#two-headsets) see in depth what the other one looks at, and their
wearers hear each other. That could be an assistive technology, too. Someone who can't easily get to a place could
see it through a friend who is there, and with [**Locked view**](#following-you-and-the-camera) on, without having to
turn their head. And a helper far away could see just what you need a hand with, and [point at it](#pointing).

![You sit in a wheelchair at your table, someone else stands at theirs, and both of you wear a Quest 3. You see their cat in depth, they see your cup, and you hear each other.](docs/two-headsets.svg)

**Hearing the place.** The sound comes along with the picture, the same in both ears.

![Someone points the tablet at a tree where a bird sings. Its picture hangs to your right, and you hear the bird in both ears alike.](docs/sound.svg)

**Not built yet:** the sound could come from where the picture hangs, so that you'd turn towards a voice as you do
in a room.

![Now, both ears hear the bird alike. If it came from the picture to your right, the right ear would hear it more than the left.](docs/sound-from-the-picture.svg)

## More ideas

Nobody has tried these yet. They are for people who can't easily get about, or just for fun, and mostly for both.
Outdoors, keep the sun off the headset's lenses: it can damage the screens behind them.

**Chess from bed.** A friend moves the pieces on a real board, and the tablet looks at it. [Pinned](#pinned-to-a-spot)
to your bed table, the board stands there as a small model, and you say your moves.

![A friend sits at a chessboard, and the tablet looks at it from across the table. You lie in a hospital bed with the Quest on. The board stands on your bed table as a small model, and you say "Knight to f3".](docs/chess.svg)

**Planting together.** You say where it goes, and a friend kneels and plants it. They wear the headset with only their
garden in view (**Picture** off, then **Show my own room**), and your tablet shows
[what the headset sees](#what-the-headset-sees-on-the-tablet).

![You sit in a wheelchair with a tablet, see on it a friend's flower bed as they do, and say where the next plant goes. The friend kneels there with a Quest on, and plants it.](docs/planting.svg)

**Riding the model train.** A phone stands on a wagon and sends its camera, and you travel through the village as if
you were as small as its people.

![A phone stands on the first wagon of a model train, which goes past a little house towards a tunnel. You sit in a wheelchair with the Quest on and wave, and the village and the tunnel are as large as if you stood on the rails.](docs/model-train.svg)

**The view from the top.** A friend climbs the lighthouse with the tablet, and you see the sea from up there while you
wait below. Away from home, that needs a network that [lets the devices reach each other](#limits).

![A friend stands at the top of a lighthouse with the tablet, above many steps. You wait below in your wheelchair with the Quest on, and see the sea with a sailing boat as they do.](docs/view-from-the-top.svg)

**A seat beside your friends.** At a concert, the tablet has the free seat between them, and you see and hear the
singer with them. That needs the same.

![Someone sings on a stage. Two friends sit before it, and on the seat between them stands the tablet. You lie in a hospital bed with the Quest on, and see and hear the singer.](docs/seat.svg)

## Planned: two phones

With one camera, both eyes see the same flat picture, or a scene whose depth the tablet has worked out. Two phones
of the same model, side by side, would give each eye a picture of its own. That is real depth, with no edges to work
out. **None of this is built yet.** It takes the phones, a plate to hold them, and a way to put their pictures side by
side in one: such a picture the page can show by now, each half to its eye, as from [another headset](#two-headsets).

**The mount.** Both stand upright on one rigid plate that stops below their cameras. A Galaxy S24 is 70.6 mm wide, so
the lenses are some 73 mm apart. Eyes are about 63 mm apart, so things would look some 14% smaller than they are.

![Two phones side by side on one plate, seen from the front, with their lenses 73 mm apart, next to a face with its eyes 63 mm apart, at the same height.](docs/two-phones-mount.svg)

**Why two.** Each phone sees the scene from its own place, so what is near shifts against what is behind it. Shown one
picture each, your eyes see that as depth, as they always do.

![From above, two phones look at a cup and at a plant behind it. In the left picture the cup is right of the plant, in the right one left of it, and each picture goes to one eye.](docs/two-phones-eyes.svg)

**Across the table.** The other person sits at their real distance, as if behind an open window. You talk both ways,
as with the tablet.

![Two phones stand on a table before someone who talks. You sit at your own table with the Quest on, and beyond a window frame the other table goes on, with them behind it.](docs/two-phones-window.svg)

**Later: turning with your head.** A motor under the plate turns the phones the way you look. The picture stays where
it is until they have caught up, so that looking about stays smooth.

![You turn your head from a door on your left to a plant on your right, and a motor turns the two phones the same way.](docs/two-phones-head.svg)

What it won't do as well:

- The phones don't take their pictures at the same moment. At 30 a second they can be up to 17 ms apart, so what moves
  quickly looks too near or too far.
- You can't lean in to get closer to things, as you can in the tablet's 3D.
- Upright, an ultrawide of 13 mm sees 74° across and 106° up and down, so less to the sides than
  the tablet's flat picture.

## In the headset

| | |
|---|---|
| Trigger, or a pinch | Puts the screen in front of you, at eye height, and lines the camera up with the way you face. With two headsets, held on, it [points](#pointing) |
| B or Y | Opens and closes the menu |
| Thumbstick up, down | Larger, smaller |
| Thumbstick left, right | Nearer, farther (it stays the same size to the eye) |
| A or X | Life-size again, 4 m away. A pinned picture comes back around you |
| Grip | Shows or hides the numbers |

With bare hands, point at the small **Menu** button below the picture and pinch. The left hand's own
menu gesture, a pinch with the palm up, should open it too (tried only in the emulator).

The screen never turns with your head. The headset redraws it at once as you look around, however late
the picture itself is, so that stays smooth.

### The menu

It has the settings of the headset's page: whether the screen moves with you, is locked or stays in
front of you, its size and distance, the picture and the sound, talking back, and the numbers. Point and pull the
trigger, or pinch; hold on to slide. The page and the menu always agree, and the browser remembers how you want the
picture to follow you.

**Talk back** works there once the microphone has been allowed on the page, as the browser can't well
ask for it in VR.

### Pinned to a spot

For a tablet that lies or stands on a table, where you look down at it, the picture can stand there too:

1. Choose **Show it in my room**, to see the table. In VR it works the same, but you can't see it.
2. In the menu, choose **Pin to a spot…**. The picture hangs on your pointer, 60 cm wide.
3. Point at the tablet, and pull the trigger or pinch.

It leans back to face you, and stays there as you walk round it and look down at it. The camera's
turning doesn't move it either. To move it, point at it and hold the trigger or the pinch: it comes along
and turns to face you. The thumbstick makes it larger or smaller. **Back around me** in the menu, or A or
X, brings it back.

The headset doesn't tell the page where the table is. Pointed down at, it's taken to be 72 cm high; for a
lower one, push the thumbstick right before you pull the trigger, until the picture stands on it.

### Following you and the camera

The picture hangs in the direction the camera points, level, however the tablet is held or turned. So what
is in it stays where it really is, and you turn your head to look at it. Three choices, on the headset's page
and in the menu; the browser remembers them.

- **The screen moves with me**, on until you turn it off: it keeps its distance as you walk. Off, it stays
  where it was put.
- **Locked view**, off until you turn it on: the picture stays in front of you and shows whatever the camera
  is turned to. When they turn, your view turns with them, and you needn't move your head. If you turn round
  yourself, the trigger brings it in front of you again.
- **Stay in front**, off until you turn it on: then it comes in front of you again by itself. It stays still while
  you look at it, so that you can look at its edges, too. Before you look past it, it glides to where you look now,
  also far up, as when you lean back. For a glance at your hands or a table it doesn't come down, only when you look
  down farther than some 35°. The trigger puts it just where you look. It needs **Locked view**, and turns that on.

When the camera trembles, the locked picture gives way by up to 5° and comes back, which steadies what is in
it. A view that turns while you don't can make you queasy. A smaller picture helps against that, and so does
your own room around it (**Show it in my room**).

Unlocked, someone can carry the tablet about, you for one, and the picture stays around you. To line
the two up, point the camera the way you face and pull the trigger. The tablet's motion sensor doesn't
know north and drifts a little over minutes; the trigger puts that right too. A camera without such a
sensor, as in a laptop, leaves the screen level.

Turn the tablet about for a few seconds the first time in VR. The headset compares how the picture slides
with how the sensor says it turned, and so learns how old each frame really is. Until then the picture
may swim a little when the tablet is turned.

Walk about with **Show it in my room**. In VR you can't see the floor, and the picture is a moment late.

### What the headset sees, on the tablet

Whoever holds the tablet can see what the headset does, too. Off until you turn it on:

1. **On the tablet**, with the camera started, tick **Show me what the headset sees**.
2. **In the headset**, choose **Allow**, on the page or in VR. The browser may give the page only your avatar, and says
   so on the page then: [step 2 here](#two-headsets) tells what to do. Do that before you enter VR.

The tablet then shows what the headset's left front camera sees: the room around its wearer, 72° across. Its own
picture goes small into the corner. What is drawn in the headset, such as the tablet's picture or the menu, isn't in it;
Meta's own casting shows that.

The headset's camera is on only as long. It goes off when that is unticked or the tablet leaves, and with **My camera**
in the menu. Its wearer is asked every time. It takes a Quest 3, and works with a Tab S7 (2026-12-29).

Whoever wears the headset may not need the tablet's picture then. With **Picture** off, in the menu or on the page, the
tablet doesn't send it, and they see only their own room.

## In 3D

Android's AR (ARCore) knows with each picture where the tablet is, which way it points and how far things
are. So the headset can stand the scene around you at its real size, and you can lean to look round things.

1. **On the tablet**, hold it the way you'll use it (lying on its side it sees more across), and tap **Start
   in 3D**, or **Send it in 3D** when the camera is on already. The first time, the browser asks whether this
   page may see the room and the camera's picture. AR takes the whole screen, and leaving that ends it: then
   the flat picture is back.
2. Move it slowly about. The page says when it has found its place, and when it knows how far things are:
   the Tab S7 has no sensor for that, and works it out from how things shift as it moves. Until then the
   picture is flat.
3. **On the Quest** there is nothing to choose. The trigger puts you where the camera is, facing its way.

- **It stays where it is.** As the tablet is turned or carried, its picture moves over the scene like a
  torch's light, and things stay put. With **Locked view** on, the scene turns instead, and what the tablet
  points at stays before you.
- **It takes you along.** When someone else carries the tablet off, you follow some 25 cm behind it. Carry
  it yourself, and the scene stays in your room as you walk through it. With **With me** off in the menu,
  you stay where you are.
- **Pinned to a spot**, it's a small model of the scene, raised out of the picture.
- **3D** in the menu, or on the headset's page, makes it flat again. **Back to the flat picture** on the
  tablet, or its own Back, returns the ordinary camera, and with it the ultrawide.

What it can't do:

- An iPad can't send in 3D: its Safari has no AR for web pages, so the button isn't there.
- AR uses the main camera, so you see 67° across, not the ultrawide's 104°.
- It knows only what the camera sees now. When you lean, what was behind something is filled in with the
  colours beside it, blurred.
- Distances come in a grid of some 144 × 90 over the picture. Outlines follow the picture itself, by how its
  colours change, so they are only as good as that: something in front of its own colour has a rounded edge,
  and not quite in place. Plain walls, glass and shiny things are guessed badly. The tablet's page says by how
  much the depth wavers.
- With the tablet at rest it knows only what it last measured. So people and things that have moved since are
  painted on what was there before. Moving the tablet a little measures anew.
- Everything is as large and as far as it is, so there's no size or distance to set.

## Two headsets

Two Quest 3s can see through each other. Each one sends what its two front cameras see, which are about as far apart
as eyes, and shows you what the other's see, one for each eye. So things have depth, without any of it being worked
out. Both ways run at once, with the sound.

1. **On both**, open the page, enter the same code, and choose **Two headsets**.
2. **On both**, tap **Start my cameras and microphone**, and allow them. The browser may give the page only your avatar.
   It says so then: tap the lock to the left of the address, allow **Headset cameras**, and start them again.
3. **On both**, tap **Allow** for the other one. That's asked once for each headset; in VR it's asked there.
4. **On both**, choose **Enter VR**, or **Show it in my room**. The trigger or a pinch puts the picture before you.

- The picture hangs where the other one looks, and what is in it stays put as they look about. They decide what you
  see: 72° across, and 58° up and down.
- **Locked view** in the menu keeps the picture in front of you instead. When they turn, your view turns with them,
  and you needn't move your head ([more](#following-you-and-the-camera)).
- Things are as large and as far as they are. You can't lean round them, as those eyes are on the other one's head.
  **3D: off** in the menu gives both eyes the same picture.
- With one head tipped sideways against the other by more than 20°, one eye's picture would be higher than the
  other's, and you'd see double. Both eyes get the same one then.
- A tablet, a phone or a computer can look on, with the same code, as **This is the headset**. It gets the left eye's
  picture.

It has not been tried with two real headsets yet. With only one, a computer can stand in for the other, and with that
it works, pointing too (a Quest 3, 2026-12-29). It sends back what it gets, so you see your own room, after the way there
and back.
On the headset, choose **Two headsets** for this too. [On the computer](#running-it-yourself), run:

```bash
npm run partner -- <code>    # beside npm start or npm run https, with the code the headset shows
```

### What goes each way

Each of you has a picture and a voice to send. Any of the four can be turned off by itself, by you or by the other one,
at any time, and the browser remembers how you left them.

| | On the page | In the menu |
|---|---|---|
| You see what they see | **See what they see** | **Their picture** |
| You hear them | **Hear them** | **Their voice** |
| They see what you see | **Let them see what I see** | **My cameras** |
| They hear you | **Let them hear me** | **My voice** |

What is off isn't sent at all, not even silence, so it takes no data. A picture takes some 11 Mbit/s and a voice 0.04, so
turning off one of the two pictures halves the data. Turned on again, it's back within a fraction of a second. The
numbers tell how much goes in and out.

So two headsets can be used in other ways, too:

- **One shows, the other watches.** Whoever shows a place turns **Their picture** off, and has only their own room
  before them. Whoever watches turns **My cameras** off. You still hear each other.
- **Talking, with a look now and then.** Both leave the pictures off until there is something to see.
- **Side by side in one room**, turn the voices off, or you hear each other twice.

With their picture off, the page has one button to go on with: **Show my own room**. In VR there is no room to see, only
the dark.

### Pointing

Hold the trigger or a pinch, and aim at something you see through the other headset. A ring shows you what you point at,
and they find a mark there, in their own room. A short pull still puts the picture before you.

- The mark is at the thing itself, so it stays there as they turn, or come closer to it.
- It stays for ten seconds after you let go. When they look elsewhere, an arrow tells them the way to it.
- They have to see their own room for that, by **Show it in my room** or **Show my own room**. If your picture is before
  them, their room shows through it meanwhile. If they can't see the mark, you are told.
- Whoever may see through your headset may point, and nobody else.

How far off a thing is comes from the two pictures: where they differ least along your ray, that is where it is. A bare
wall has the distance of what is on it. Right at the edge of a thing it may be the wrong one of two, which the ring shows.

With only one headset, the computer that stands in for the other sends your marks back to you. So what you point at in
its picture is marked in your own room, where you can see how well the two fit.

## Life-size

Things look life-size when the screen fills the same angle as the lens sees. The camera page sets the
lens by itself whenever the camera changes, and says how it knows: from the device's own figures for
the Tab S7, from the spec sheets for the Galaxy S23 and S24, and a guess for anything else. If things
don't look life-size, change the number (a smaller one makes everything larger). It's kept for that
camera; **Set it for me** gives it back.

| Lens | 16:9 sees | 4:3 sees |
|---|---|---|
| Tab S7 main, 26 mm | 67° × 41° | 67° × 53° |
| Tab S7 ultrawide, 13.6 mm | 104° × 71° | 104° × 87° |
| Galaxy S23 or S24 main, 24 mm | 72° × 44° | 72° × 57° |
| Galaxy S23 or S24 ultrawide, 13 mm | 106° × 74° | 106° × 90° |

These are worked out from the lenses, and a device may crop its video further. To check, stand the
tablet 1 m from a wall: 67° across is 1.33 m of wall, and 104° is 2.56 m.

On the Tab S7, Chrome starts with **Back camera 2**, the ultrawide, which fills more of your view.
**Back camera 0** is the main lens, sharper and narrower. On another device, if the **Camera** list has
more than one back camera, try each.

## The numbers

| | |
|---|---|
| delay | From Chrome receiving a frame from the camera to the headset being able to show it. On one PC it was mostly within 15 ms of the true figure. It leaves out the camera's own time before that and the headset's display. |
| waiting | How long frames are held to be shown evenly. It grows when the network is uneven. |
| encoding, decoding | A frame's time on each device. "By the chip" is the video hardware, "by the processor" is slower and warmer. |
| held back by | What keeps the camera from sending more: its own speed, or the network. |
| froze | How often the picture has stopped for a moment. |
| depth | In 3D: how fine the distances are, how often they come, and how much each map takes; and how many pictures were there before it, and had to wait. The delay is then from AR on the tablet handing over a picture to the headset drawing it, as its number tells. Here too, the camera and the headset's display add their own time. |
| all data | Everything that goes between the two devices, in and out: pictures, sound, and what belongs to them. |
| drawing | How often the headset draws, 72 to 120 times a second, and how often it was late with it. If that is more than now and then, the headset is what can't keep up. |
| straight, or through a relay | Whether the devices reach each other directly. |

**Picture**, **Data for the picture** and **Video format** on the camera page are there to be
compared. When the network is short, the picture keeps the size you chose and comes less often.

## Who can watch

The code brings the devices together, but it doesn't open the camera. The camera's page asks about
each new device, and sends nothing until someone taps **Allow**. It then remembers that device, so you
can come back with nobody there. **Ask about everyone again** forgets them all. The camera is off until
**Start camera** is tapped, also after a reload.

The headset's own camera is stricter: when the tablet asks for
[what the headset sees](#what-the-headset-sees-on-the-tablet), its wearer has to allow that every time.

## What we've found

On a Galaxy Tab S7 (Chrome 159) and a Quest 3 (browser 158), over home Wi-Fi (2026-12-27 and 28):

- The two met, and the picture went straight between them at 1920 × 1080 from the ultrawide, about 24
  frames a second to each of two tabs on the Quest, 7 to 9 Mbit/s each.
- The tablet's chip encodes VP8, at 32 to 36 ms a frame with two tabs watching.
- The network took 7 to 62 ms there and back.
- **On 5 GHz Wi-Fi 6** (timed with `ping`, the site not running): each device and the router are 4 ms apart
  there and back, 99% within 8 ms, and nothing got lost. From the tablet to the Quest and back it's usually
  8 ms, but 5 to 10% took 30 to 85 ms. It seems the Quest's Wi-Fi naps between packets: while it sent a small
  one of its own every 20 ms, none took more than 23 ms. With the picture running that makes no difference:
  sending such packets from the headset's page or not, switched every 7.5 s for a minute, the slowest 5% of
  770 pictures each came 51 ms after the quickest. So the page doesn't.
- **In VR, in 3D, on 5 GHz:** 27 to 29 pictures a second at 10 to 12 Mbit/s, none lost, 125 to 137 ms from the
  tablet to the headset drawing it, whose display adds up to 25 ms. Of those, encoding takes 20 ms, arriving
  whole 8, waiting to be shown evenly 27 to 54, and decoding 15 to 19. **On 2.4 GHz** (Wi-Fi 4, the signal
  strong) it's about as good: 129 to 142 ms, 49 to 61 of them waiting.
- With the ultrawide at 13.6 mm, things look life-size in the headset.
- Not measured yet: the flat picture's delay in the headset, and its rate with one tab alone.
- **3D works between the two:** 28 to 30 pictures a second, each with its depth, 3 ms of the page's work and
  20 ms of encoding for each, and about 12 Mbit/s. With a made-up room in place of the camera, a picture took
  85 ms from the tablet to a browser on a PC.
- **It looked a little glitchy at first.** Two causes were found, and are fixed since: a picture that was there
  before its depth was laid over another's, and depth that wavers was shown as it came. It's better since.
- **The Tab S7's depth** wavers by 2.0 to 2.2% from one picture to the next. Standing still on a table, it
  gave none at all: 0 of 253 pictures. The scene went flat then, until the tablet was moved. Now the last
  known depth stays in use while the tablet is about there, and the scene stays in 3D on the table.
- **Its edges were jagged**, as they went along the depth's cells, each 9 points of the picture wide. In the
  running picture (1746 places in 20 pictures), 99% of the steps in depth had a clear change of colour close by,
  usually half a cell farther out. So that is where things end now, and in the headset it looks much better.
  The headset draws 90 frames a second, about one of them late, with its graphics chip some 30% busy at 456 MHz.
- AR ends when another app comes to the front. The ordinary camera is back once the page is on the screen again.

On one Quest 3 (browser 158), with a page made for the test (2026-12-29):

- **Its two front cameras run at once** for a web page, 1280 × 960 each and even 1728 × 1728, 30 pictures a second,
  also in VR and over one's own room. The headset still draws 90 a second.
- Both take their pictures at the same moment, or 17 ms apart once one stream has lost a picture. With one of them
  opened anew until they matched, both eyes saw the same moment 99% of the time.
- A picture is in the page 22 ms after its light, and shows 72° across.
- **Sent to itself**, both as one picture of 2560 × 960: 69 ms from the light to being on show, without the way over
  Wi-Fi, at 9 Mbit/s. As H265, the chip codes one in 11 ms and decodes it in 7. The quality looked good, and things
  had depth.
- **With a PC standing in for the second headset**, over home Wi-Fi, the whole way works. The PC got 30 pictures a second
  of 2560 × 960, at 11 Mbit/s as H265, as a rule 64 ms after the Quest had put them together (55 to 101 ms).
- **Pointing**, with the PC standing in: the marks were right on what was pointed at, some 2.3 m away, by the look of it.
  With the trigger held for 3 s, the distance stayed within 1 cm.
- So the page can't be far off with how it takes the cameras to sit, as one degree would have been 4 cm there: 11° down
  and 6 cm before the eyes, unless the browser says so (`lensRotation` and `lensTranslation`, which Meta has
  [proposed](https://github.com/w3c/mediacapture-extensions/pull/167)). Below **What you send** it tells which it is. If
  marks are all too high or too low by the same angle on another headset, this is why.
- **The switches**, with the PC standing in: with **Their picture** off, 0.03 Mbit/s went to the headset instead of 9. With
  **My cameras** off, 0.03 came from it instead of 12. Turned on again without leaving the room, they sent a picture 0.2 s
  after they were on. But it took two minutes until that had its 12 Mbit/s again, as Chrome had begun anew at 4. It now
  goes on at the rate it had come to, which has been tried with made-up cameras only.
- Not known yet: how it is between two headsets.

In Chrome 156 to 158 on one PC (2026-12-27 to 29):

- **Starting:** left to itself, Chrome sent the picture at 480 × 270 for more than 11 s. It now starts
  at 1920 × 1080 (`public/js/sdp.js`). Only the first picture is told where to start. Told again for a later one, Chrome
  forgot what the connection had come to carry, and fell from 6.1 to 4 Mbit/s.
- **Starting at the same moment**, as two do that have let each other in before, one with a voice and the other with a
  picture: in about one of seven tries they lost each other, and again as they met anew. The one that gives way couldn't
  take the other's numbers for what goes into the packets' headers. With a place for a sound always first, those are the
  same, and it went well 15 times of 15.
- **Stopping and starting again:** with a relay 20 or 30 ms away, a page that left its room and was back within 2 s often
  wasn't found by the other one for 50 s and longer, which still waited for a connection made as it left. Such a page now
  says nothing more at the relays until it's back. Then it was found again within 0.7 s, 72 times of 72.
- **After the network dips** (a busy scene, held to 0.3 Mbit/s for 5 s): Chrome's own way, a smaller
  picture, had not grown back 9 s later. Keeping the size, it was back in 2 s.
- **Turning with the camera:** a made-up camera swung 30° to each side past a fixed mark, as fast as 47° a second.
  Hung by the frame's time as the headset learns it, the mark stayed within about half a degree of its
  place; by the sensor's latest word, it was off by up to 9°. It takes 1 to 3 s of turning to learn.
- **In 3D:** a made-up tablet was carried about in a made-up room. Seen from where the camera began and from
  a step to the side, two marks were within 0.1° of where they are; shown flat, they were 3° to 10° off.
- **In 3D, what goes wrong:** where the depth and the place came 0.15 s after their pictures, the marks jumped by
  4° to 7° as it was at first, and once by 14° just because the PC was busy. Showing only complete pictures,
  they stay within 0.1°. With distances that waver by 2.5% and edges that tremble by a cell, 1.1% of the scene
  changed from one picture to the next while nothing moved; steadied, 0.6%.
- **Edges in 3D:** seen from a step to the side, with a depth whose edges tremble as a real one's, the side of a
  post was 0.4° off along the depth's cells, in places over 4°, and 6% of the wall beside it had the post's
  colour. Along the picture's own outline it's 0.04° off, and nothing is smeared. In a made-up scene with a
  figure, a slanted bar and a thin pole, outlines were 1.6 to 2.5 times as long as they are, for all their
  corners; now it's 1.1 times. At rest, 0.1% of the scene changes from one picture to the next. Drawing it takes
  the graphics chip half as long, and each new picture a little longer.
- **Two headsets:** both made up, one of them in a room that is known exactly. A post 80 cm from its wearer was
  within 0.1° of where it is, for each eye of the other. While its wearer looked about, the post stayed within 0.2° of
  its place as a rule, and within 0.5 to 0.9° 95% of the time.
- **Pointing:** in a made-up room, a mark was within 1 cm of a ball and a post 80 cm away and within 4 cm of a spot on a
  wall 3 m away, and as a rule within 3 cm of the post while its wearer's head swayed. Of 1500 spots there, chosen by
  chance, 94% came out within a tenth of their distance, and as a rule within about 1%, also with a camera's noise.
- **What is turned off takes no data.** Of 7 to 10 Mbit/s one way, 0.04 were left without the picture, and 0.002 without
  the voice, too. A microphone that is only muted goes on sending 0.01. The picture was back 0.2 to 0.35 s after it was
  turned on at the other end.
- **The delay figure**, checked against the time drawn into the picture itself: with an easy scene,
  true 56 ms, shown 47 to 49; with a busy one, true 251 to 264 ms, shown 258 to 275. One reading, as
  the delay jumped, was 57 ms too low.

## Limits

- One lens gives no depth: except [in 3D](#in-3d), the picture is flat, however large.
- With several cameras on one code, the headset shows the last one to start.
- Some networks keep devices from reaching each other directly. Those need a TURN relay, which isn't
  set up.
- The tablet's screen must stay on, with this page on it, or Chrome stops the camera. The page keeps
  the screen lit.

## Running it yourself

### How it gets online

With every push to `main`, the page is installed, tested, and `public/` published as it is, in two places. They are the
same, and devices find each other from either.

- **<https://ariamokr.github.io/sharesenses/>**, by GitHub: `.github/workflows/pages.yml` does it through the sites' own
  [workflow](https://github.com/AriaMoKr/common/blob/v0.8.4/.github/workflows/pages.yml). It takes one setting there:
  **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- **<https://ariamokr.gitlab.io/sharesenses/>**, by GitLab, from a private copy of this repository: `.gitlab-ci.yml` does
  it. Two settings there matter. Who may open it is under **Settings → General → Visibility, project features,
  permissions → Pages**: at first only the project's members, and here **Everyone**. And under **Deploy → Pages**, with
  **Use unique domain** turned off, its address has the project's name.

A browser keeps its choices, and whom it allowed, by address: at the other one, each device asks once more. And what it
allows holds for all of `ariamokr.github.io`, or `ariamokr.gitlab.io`. Whoever opens the page still gets no camera without
the code and an **Allow**.

### From this computer

To try changes before they are pushed:

```bash
npm install
npm start        # http://127.0.0.1:8097/
```

Browsers give a page the camera and VR only over https or from `localhost`. So each device borrows the
PC's address with adb, over USB or Wi-Fi debugging. adb comes with Android's platform-tools, and with
Meta Quest Developer Hub in `resources/bin`. Both devices need USB debugging on (the Quest in developer
mode).

```bash
adb devices                                    # the serial of each device
adb -s <tablet> reverse tcp:8097 tcp:8097
adb -s <headset> reverse tcp:8097 tcp:8097
```

Then open `http://localhost:8097` on both, and go on as under [Trying it](#trying-it), with both on Wi-Fi: only the
page comes through adb. A browser keeps its permissions, and whom it allowed, by address, so each device asks once
more there.

### At home, over https

For a device that can't use adb, such as an iPad, or to do without it:

```bash
npm run https    # https://<this computer's address>:8497/, and http://127.0.0.1:8097/ as before
```

The first time, it makes this computer's own certificate with openssl, in `~/.telep`, and it prints the
address. The certificate is renewed by itself when it runs out or the computer's address changes.
Devices don't know it, so each has to be told once:

| | |
|---|---|
| Quest | Open the address in its browser, then **Advanced**, and proceed. |
| Android | The same. Or trust it for good: open `/telep-ca.crt` at the address, then install it in Settings as a **CA certificate** (search for that). |
| iPad, iPhone | In Safari, open `/telep-ca.crt` at the address, go past the warning and allow the download. In Settings, install it under **General → VPN & Device Management**, then turn it on under **General → About → Certificate Trust Settings**. |

A device that trusts it can't be fooled about any other site: it can vouch only for `localhost`, this
computer's name and addresses on private networks (`test/cert.test.js` tries). Take it off a device
that no longer needs it.

Anyone on the home network can open the page then, but not a camera, which still takes the code and an
**Allow**. A browser keeps those by address, so at a new address it asks once more. If a device can't
reach the page, the computer's firewall must let this Node in on private networks. Keeping the
computer's address the same (a reservation in the router) saves telling devices again.

An iPad has run it, and it worked (2026-12-27). A Quest 3's own cameras work this way, too, though it was only
told to go past the warning (2026-12-29).

## Developing

```bash
npm test         # the logic, in Node
npm run e2e      # both devices in headless Chrome, about a minute; --shots <folder> keeps pictures
npm run e2e -- pin    # one of its parts: devices, vr, pin, swing, deep, tablet, pair, ways, point, back or echo
npm run preview  # public/social.jpg, from docs/social.svg: what a link to the page shows
```

`CLAUDE.md` describes the files.
