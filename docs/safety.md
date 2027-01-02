# What is sent to a vehicle: when, to which, and what is said about it

The safety rule of `AGENTS.md` ("Safety-relevant actions are explicit") for the whole app. A change to any of this changes this page and the test beside it.

Where a test is named without its folder: `link-safety` is `packages/core/test/link/safety.test.ts`, `host-safety` is
`packages/core/test/host/safety.test.ts`, `ui-safety` is `packages/ui/test/safety.test.ts`, `app-safety` is `apps/desktop/tests/safety.spec.ts` and
`read-only` is `packages/outputs/test/read-only.test.ts`. The others are found by their names. A `.sitl` test flies ArduPilot's simulator; the rest use
scripted or made-up vehicles. "Read" means that the code was followed and no test shows it.

## Each kind of command

| What | Sent by | Asks first | Sent again without an answer | What is said | Proof |
|---|---|---|---|---|---|
| Arm | The state in the top bar, swarm's Arm, a joystick button, Resume Mission, a plugin, a script | "Arm Vehicle", which can be turned off | Every 10 s, 3 times; not once its heartbeat shows it armed | The refusal with the vehicle's reasons; that it didn't answer and may have armed all the same | link-safety, ui-safety, link.test |
| Disarm | The same | No | The same. It goes out at once, also while an arm waits for its answer, and ends that arm | The same | link-safety |
| Force arm, force disarm | The question after a refusal | Yes, with the danger in words | As arm | As arm. Not offered after no answer | ui-safety |
| Mode | Top bar, action cards, map, joystick | In a failsafe; always with `ask_mode_change` | Never. `SET_MODE` goes twice, 10 ms apart. A newer mode goes out at once and replaces the one that waits | The refusal, or that there was no answer | link-safety |
| Motor test | Spin, Spin All, One by One, with the page's switch on | The switch | Never | The vehicle's own words | setup/host.test, app-safety |
| Motor stop | Stop, Esc, the switch, leaving the page, closing the window, Disconnect, quitting | No | Every second, 3 times, until it is heard; three times in 100 ms when nobody is left to hear it | "The motors may still turn: keep clear" when it isn't heard | setup/host.test, host-safety, app-safety, motors-stop.sitl.spec |
| Motor reversal | A motor's Reverse tick on Motor Setup | No | As several parameters | That it takes a restart, or why it can't be reversed. The restart is a button of its own | motor-reversal.test, setup-mandatory.spec |
| A driven output (servo test, a plane's motor) | Its buttons | A plane's motor, the first time | The pulse each second while it runs | What it couldn't set back | setup/host.test, host-safety |
| Compass/motor calibration | Start; Finish and Cancel end it | No; the page warns that the motors spin | The start, 3 times while nothing is heard; then it is told to end | How it ended | compassmot.test, host-safety, app-safety |
| Servo, relay | Actions, joystick | No | Set ones 3 times, 2 s apart; repeating ones never | The answer | link.test, link-safety, actions.test |
| Camera trigger | Map, Actions, joystick | No | Never; `DIGICAM_CONTROL` follows only where the command is refused | The answer | link-safety, host-safety |
| One parameter | A control, once it is changed | Out of its range | Every 0.7 s, 3 times: the same value | A toast, or a window with the reason | ui-safety, params.sitl.test |
| Several parameters | Write, a page's button | By page | The same; stops at the first not taken, or lists them | The same | ui-safety, params.sitl.test |
| Storing parameters | 10 s after a write | No | Once, to each vehicle written to | Nothing | host-safety |
| Mission, fence, rally | Write | By its checks | By the protocol: what the vehicle asks for | A window with how far it is, then the failure | plan.test, plan.sitl.test |
| Reboot, bootloader | Its buttons, all through `rebootAutopilot` | Yes, and Enter is No; refused while armed | Twice at once | That it reboots, or the refusal | link.test, reboot.test |
| Calibration, flashing the bootloader | Its buttons | By page | Never | The answer, after up to 25 s | link-safety |
| Firmware | Upload | Yes | By the bootloader's protocol | Each step, and the failure | flashing.test |
| RC override, manual control | A joystick that was enabled | No | 25 to 100 times a second, as it is read | The chip in the top bar | joystick.test |
| Giving the channels back | Disable, another vehicle selected, Disconnect, no reading for 1 s, quitting | No | 6 times in 120 ms | | joystick.test, host-safety |
| On touch: arm, disarm and every mode but Loiter | The state in the top bar, the foot of FLY, the ring on the map | A slide, sent at 90% of its way; let go sooner, canceled or another vehicle chosen: nothing | As with a mouse | As with a mouse | touch.test, touch.spec |
| Anything from a joined phone or tablet | The device that has control | The computer's person hands control over | Never: what waits when the connection goes fails at once | That the computer, or another device, has control | share.test, share.sitl.test |
| Scripts and plugins | Run, and a plugin that is turned on | By what they call | As each call above, until Abort, or the plugin is turned off or ended: nothing more is sent after that | What each call answered | scripts/abort.test |
| RC override of a script | The script | No | As the script sends it. After Abort it is not given back: ArduPilot lets go after `RC_OVERRIDE_TIME` | | Read |
| Swarm | Start, and the buttons over the list | Takeoff of a sequence | The targets 5 to 10 times a second; commands as above | By vehicle | swarm.test, host-safety, swarm.sitl.test |
| Waypoint Leader's takeoff | Start | No | Never: mode, arm and takeoff go once to each. It waits up to some 5 s for the heartbeat that shows them | The run ends, with the vehicle's name, when it disarms or leaves Guided after that, or was never heard armed. Nothing more is sent: one that is up holds | swarm.test, swarm.sitl.test |
| Swarm Stop | Stop, closing its window | No | | "Stopped. Nothing more is sent." Nobody else is armed or taken off; what flies holds or loiters | host-safety |
| Origin of the EKF | Map | Its altitude | Never | That a link only reads; the vehicle has no answer to it | host-safety |
| SiK radios: settings, reset, failsafe | Save Settings, Factory settings, Set R/C failsafe | Before a reset, and where the two radios would no longer hear each other | Once, the same value; a restart never. The remote first, if it is still there, or nothing is written | By setting, what a radio didn't take | sik/radio.test, radios.spec |
| SiK firmware | Upload Firmware | Yes | By the bootloader's protocol | Each step, and the failure | sik/radio.test, radios.spec |
| Wi-Fi module (ESP8266) | Save Settings, Reset to Defaults | Yes | Each parameter up to 4 times, the same value; the restart once | What it didn't take, before it is told to restart | sik.test |
| Terminal | Enter; its Reboot | Reboot only | Never | What the vehicle prints | sik.test |
| Signing key | Use, Disable signing | Yes | Twice at once. Refused while it is armed | Done only once the vehicle's own packets prove the key; or else the old key is back | signing.test |
| CAN node: parameters | Write | Yes, with the old and new values | Every second, 4 times: the same value | Those not written, and whether the node keeps them | dronecan.test, dronecan.sitl.spec |
| CAN node: restart, firmware | Its buttons | Yes | Never | Whether it restarts, or took it | dronecan.test |
| Autopilot set up for SLCAN | Connect, with SLCAN chosen | Yes, with the parameters | As parameters; `CAN_SLCAN_SERNUM` twice without an answer | The failure | Read |
| Corrections (RTK) | Connect on the RTK page | No | Never | How much goes out | rtk.test |

What repeats itself when it is sent again (a motor test, a picture, a repeating servo or relay, a winch, a relative heading, Flip, Save Trim, Save WP) goes out once.

## Sent with no press

The link itself sends a heartbeat each second, the stream rates (every 38 s when they are off), requests for the version, the banner and missing
parameters, `TIMESYNC` answers, the `TERRAIN_DATA` the vehicle asked for, `ADSB_VEHICLE` of nearby traffic when ADS-B is on, the transponder's status
rate, camera and gimbal requests, and a read of item 0 as it arms. None of it arms, moves, changes a mode or writes a parameter or a mission.
Tests: link-automatic.test, link-automatic.sitl.test, terrain.sitl.test.

## Which vehicle

| Case | What happens | Proof |
|---|---|---|
| Another vehicle is selected while a question is open | The answer is about the one it was asked for | app-safety |
| Another is selected while several parameters are written | All go to the first | ui-safety |
| Another is selected while a mission, fence or rally is written | It goes to the one Write was pressed for, with the radii after it; also when another is selected at the questions before | app-safety |
| Another is selected while a parameter file is written | All of it goes to the first | ui-safety |
| Another is selected, or another port picked, after a SiK radio was loaded | The settings shown are dropped: Save waits until that radio is loaded | radios.spec |
| Another is selected while a Wi-Fi module is read | What the first answers is not shown for the second | app-safety |
| Another is selected while a CAN bus is connected | It stays the bus of the first; the page and each question say whose it is | ui-safety |
| It takes off while an Ateryx page asks | Nothing is sent | ui-safety |
| Another is selected during a compass/motor calibration | Finish goes to the one it runs on | app-safety |
| The link process was started again while a dialog was open | The old key belongs to no vehicle: an error, nothing is sent | host-safety |

## When nothing is sent

| Case | Proof |
|---|---|
| Every page of SETUP is opened and left | setup-mandatory.spec, setup-optional.spec |
| Every tab of FLY that shows, PLAN, and every page of CONFIG is opened | app-safety |
| A link that only reads; a log that is played | `check` in `core/src/link/commands.ts` and `Link.send`: link.test, host-safety. Radios, modules, terminal, CAN, signing, corrections: read-only. The OSD's slots: slots.test. Missions: read |
| An effect that React runs twice | Read: no effect calls what changes a vehicle, but for the stop of the motors, which may go twice |

## Units

With altitude and distance in feet and speed in knots, what is typed goes out in meters and m/s, converted once. In app-safety:

- FLY: speed, altitude and loiter radius of the action cards, the altitudes asked for on the map, the floor of a stacked orbit. Takeoff takes meters
  whatever the unit, and says so.
- PLAN: WP Radius, Loiter Radius, Default Alt, an altitude in the table, Takeoff, Modify Alt, home; a survey's altitude and speed; the radius of a circle
  of waypoints.
- GeoFence: its limits, its margin and the RTL altitude (in centimeters on the vehicle).

Nothing is converted on the joystick's and tuning pages, which show the parameter's own unit, nor for a fence circle's radius, a loiter radius in the
table and the swarm's numbers, which are in meters. A survey file has its numbers in the units it was saved in, and doesn't say which.

## Not proven

- None of the stops was tried on a real flight controller with motors. In the simulator the motors stop within about 0.2 s of closing the window,
  quitting, reloading the page and killing the window's process, with the built app and with a packaged one for macOS. Those for Windows and Linux were not tried.
- Where the whole app is killed at once, or the computer loses power, nobody is left to stop a motor test: in the simulator the motors went on
  turning. It ends after the time it was given, so keep that short. The same goes for a vehicle that is out of reach, and an output of a plane's motor
  has no end of its own.
- Saving to a SiK radio restarts it, and with it the connection, also while the vehicle is armed.
- SiK and Wi-Fi modules were tried against made-up ones and CAN against the simulator, none on real hardware.
