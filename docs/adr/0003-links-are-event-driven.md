# 0003. Links are event driven

Status: accepted, 2026-12-17.

A link can be read by blocking: whoever waits for an answer reads packets itself, and everyone else is kept quiet meanwhile. `packages/core/src/link` waits by subscription instead, with a fixed message order, timeout and retry count for each request.

Consequences:

- Requests for different things run side by side. Only the same command, the same parameter or two mission transfers to one vehicle wait for each other. A disarm never waits for a mission or a parameter list.
- Setting a mode waits for the vehicle's answer to `DO_SET_MODE` and reports it.
- Set Waypoint is confirmed by a `MISSION_CURRENT` for that waypoint. Any other is not taken for one: the vehicle also sends them regularly, and success would be reported early.
- A mission whose count the vehicle refuses stops there: no items are sent after it.
- `COMMAND_INT` waits on `IN_PROGRESS` as `COMMAND_LONG` does, and does not take it for a failure.
- An integer parameter received in a float is kept whole. Rounding it to seven digits would change values over 10,000,000.
