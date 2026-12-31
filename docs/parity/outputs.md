# Outputs and auxiliary links

Ours: `packages/outputs/src`, `packages/core/src/outputs`, `packages/core/src/api/{outputs,traffic,tracker,remoteid,signing,services-ssh}.ts`, `packages/services/src/ssh-logs/ssh-shell.ts`, `packages/ui/src/windows/outputs`, `packages/ui/src/map/airspace`, `packages/ui/src/setup/pages/tracker-ui`.

Tests. **U** `packages/core/test/outputs`, `packages/outputs/test`, `packages/services/test/ssh-shell.test.ts`: bytes, or real sockets on this computer. **S** `apps/desktop/test/outputs.sitl.test.ts`: ArduCopter 4.7.2. **E** `apps/desktop/tests/outputs.spec.ts` (made-up vehicles, unless noted) and `outputs.sitl.spec.ts` (the app with ArduCopter).

| Row | What | TP source | Proof |
|---|---|---|---|
| P-OUT-01, P-UP-15 | Mirror: serial, TCP client and server, UDP both ways, several at once, read only or not, added and stopped while connected | `Controls/SerialOutputPass.cs` | S: a second ground station loads the parameters and changes the mode through it, a read-only one can't. U, E. A serial port: not proven |
| P-OUT-02, P-FIX-08 | NMEA, Ctrl+G | `Controls/SerialOutputNMEA.cs` | U, E. Against a tlog that TP wrote out: not proven |
| P-OUT-03, P-UP-24 | Cursor on Target over multicast, UDP, TCP both ways, serial; goes on without its window; tracks end | `Controls/{CotTransports,CotSender,SerialOutputCoT}.cs` | U, E (window). TAK itself, serial: not proven |
| ours | Cursor on Target, received: what TAK sends on the output's connection (XML events, and TAK Protocol version 1 packets on a mesh) is drawn on FLY and PLAN: units, spots, lines, areas and circles, until stale or deleted (`t-x-d-d`); Map Settings, Overlays, Cursor on Target hides them and the plugins' objects. The plugins' shared objects are sent with the vehicles. Written from ATAK's conventions for drawings | none in TP | U (`cot-objects.test.ts`, `streams.test.ts`), E (the layer and its checkbox, with made-up objects). TAK itself: not proven |
| ours | TAK both ways, set up in the Cursor on Target window (the maintainer's decision, 2026-12-31, instead of on at first): Share CoT to TAK (`CoT_share`) runs the output, Receive CoT from TAK (`CoT_listen`, `CoT_listen_group`, `CoT_listen_port`) listens to a group, 239.2.3.1:6969 at first. Both are off at first and kept: they start with the app until turned off, and an output that can't start is tried again every 5 s. Each has a card in Connection only while it is on. A multicast output reads nothing back; one over TCP, UDP or serial does. The row TAK had in the list of what connects by itself is taken out of saved lists, and goes on in the window where its address was changed. Units are drawn with MIL-STD-2525's frames in the colors of their side (`map.cot.*`) | TP: started by hand in its window | U (`streams.test.ts`: the group; `moved-settings.test.ts`), E (both cards, kept over a start). TAK itself: not proven |
| ours | The Mirror's links are kept (`SerialOutputPass_links`) until stopped: each waits for a vehicle, copies its connection until that is closed, and goes on with the next. One that can't be made is tried again every 5 s. A log that is played starts none, one that controls doesn't start on a read-only connection or while a joined device has control | TP: gone with the connection | U (`streams.test.ts`, `mirror-links.test.ts`), E (kept over a start) |
| P-OUT-04 | microdrones | `Controls/SerialOutputMD.cs` | U (checksum), E (opens) |
| P-OUT-05 | Support Proxy | `Controls/SerialSupportProxy.cs` | E (window). ArduPilot's server: not proven |
| P-OUT-06 | Follow Me, in Guided only | `Controls/FollowMe.cs` | S: flies to a GPS on TCP and is left alone in Loiter. U, E |
| P-OUT-07, P-FIX-08 | Moving Base, its place on the map, the rally point taken along | `Controls/MovingBase.cs` | S: the rally point read back. U |
| P-OUT-09, P-UP-04 | Web server: every address, WebSockets, limits, no way out of its folders, commands from this computer only | `Utilities/httpserver.cs` | U: each address and the attacks. S: `/guided` flies there. E: start, stop |
| P-VID-25 | `/hud.jpg`, `/map.jpg`, `/both.jpg` as moving pictures, made only while somebody looks | the same | E with ArduCopter: the JPEGs are taken from the stream, decoded, and differ |
| PLAN | View KML, `/network.kml` and `/wps.kml` | `GCSViews/FlightPlanner.cs` 4611 | E in the app. Google Earth: not proven |
| P-OUT-10, P-MAP-12, P-FIX-36 | ADS-B from adsb.fi-style services, dump1090 (Beast, AVR, BaseStation) and the vehicle; threat colors, smooth motion, tooltip, rings, warnings said, ADSB_VEHICLE back to the vehicle, `/adsb` | `ExtLibs/Utilities/adsb.cs` | U with made-up feeds. E: drawn on FLY. The tooltip, the rings, the words said, a live service and a receiver: not proven |
| P-MAP-13 | No-fly zones from KMZ, Hong Kong's from the internet | `NoFly/NoFly.cs` | U. On the map: not proven |
| P-MAP-14, P-FIX-28 | US TFRs, with the status in 2D Map Settings | `NoFly/TfrLayer.cs` | U: TP's tests under their names. Live, on the map: not proven |
| P-MAP-15 | Airports, on PLAN always as in TP | `airports.csv` | U. On the map: not proven |
| P-OUT-11 | Antenna Tracker: Maestro, ArduTracker, DegreeTracker; Find Trim Pan; goes on when the page is left | `Antenna/` | U: bytes, and a made-up serial port. E. Servos: not proven |
| P-OUT-14, P-UP-26 | Remote ID: identity, the operator's place from a GPS, status, emergency; the status on the FLY map | `ExtLibs/ArduPilot/OpenDroneID.cs`, `Plugins/OpenDroneID2` | U with a made-up transmitter and an NMEA GPS on TCP. E. remoteid.sitl.test: ArduPilot passes it on to a made-up transmitter and arms only with it. A real transmitter: not proven |
| P-CONN-18 | SERIAL_CONTROL port: `MavlinkPort`, `packages/core/src/sik/mavlink-port.ts` | `MAVLinkSerialPort.cs` | see firmware-radios.md |
| P-CONN-19, P-FIX-27 | SSH terminal, as a window and as the Terminal page's SSH choice | `Utilities/SSHTerminal.cs` | U and E in the app, against an SSH server in the test. SFTP logs: logs-ui.md |
| P-CONN-20, P-UP-26 | Signing keys | `Controls/AuthKeys.cs`, `ExtLibs/ArduPilot/Mavlink/MAVAuthKeys.cs` | S: set up, refused without the key on the second port, taken with it after connecting anew, switched off. U: the file, import of TP's. E |

## How the signing keys are kept

`signing-keys.json` in the app's folder is AES-256-GCM. Its key comes by scrypt from a random secret in `signing-keys.secret` beside it; only the user can read either file. TP derives it from the network adapter's address, which anyone can read, and which changes. This protects a copied or shared `signing-keys.json`. It doesn't protect against a program that runs as the user, or against somebody who has both files. A file that can't be read is never written over. TP's `authkeys.xml` and `.v1` can be imported on the computer that made them.

A key is the SHA-256 of the passphrase, as in TP, so TP and this app reach the same vehicle with the same passphrase.

## Other than in TP, on purpose

- The web server is off until it is turned on, and is for this computer. Other computers may look if that is ticked, but never send.
- Follow Me, the Mirror and the Support Proxy stay with the vehicle or link they began with. TP's follow the selection. The Mirror goes on with the next one once that link is closed.
- Follow Me, Moving Base's rally point and a Mirror that controls are refused on a read-only connection.
- The SSH password isn't kept.

## Bugs in TP fixed here

- `Controls/SerialOutputPass.cs`: what the other end sent was read only when the vehicle sent something; a second TCP client took the place of the first.
- `Controls/SerialOutputNMEA.cs`: the HOM sentence had plain degrees, speeds were in the display's unit, numbers had the system's decimal comma, and 59.99999 minutes became 60.
- The web server: a picture on another site's page, or a page of another program's server on this computer, could send the vehicle to a point by `/guided`. Only this server's own pages and programs of this computer may command (U).
- The web server's WebSockets: a page served from an IP address could listen in, and one of another program's server on this computer could send MAVLink. Only this server's own pages and programs may (U).
- `Utilities/httpserver.cs`: on for every network adapter; SYS_STATUS was overwritten by META_LINKQUALITY; WebSocket frames over 64 kB were broken; WebSocket writes were taken from any computer; "Sent" was answered though it failed; `/hud.html` loaded scripts from other sites.
- `ExtLibs/Utilities/adsb.cs`: Beast escapes and short reads, AVR with fewer than four `*`, velocities one knot off, Gillham altitudes, receivers that waited for the web service, the altitude difference taken from the height above home, and one plane as two where addresses were written differently.
- `MAVLinkInterface.cs` 5265: the time of the vehicle's signed messages is worked out and not used. A computer whose clock is over a minute behind was refused by the vehicle. Ours goes on from the vehicle's time (S, U).
- `Controls/AuthKeys.cs`: a key that the vehicle refused (armed, or not over USB) was used anyway, which locked the link out. Ours takes the former key back and says why.
- `MAVLinkInterface.cs`: packets the vehicle had signed before its key was taken off came after it, and turned signing on again here. Ours is off once the vehicle sends unsigned ones (U, S).
- `MAVAuthKeys.cs`: the keys were lost when the network adapter changed.
- `Antenna/Maestro.cs`: what is behind was reached over the top with the wrong pan. `Antenna/ArduTracker.cs`: Reverse read back inverted. `Antenna/TrackerGeneric.cs` `tm1_Tick`: a search that failed left the trim at 0.

## Not ported

- The EU's no-fly zones: TP's address for them is empty, so it never shows any.
- TP asks Cloudflare where the computer is, to decide on Hong Kong's zones. Ours goes by the map.
- The scripts of other sites in TP's `/hud.html`. Ours is a page of its own.
- TP's `OpenDroneID_UI` tab on FLY is a window here.

## Origin

`packages/ui/src/map/airspace/sprites` are tar1090's aircraft (GPL), from TP. `packages/outputs/src/data` is made from TP's own files by `tools/outputs/data.ts`.
