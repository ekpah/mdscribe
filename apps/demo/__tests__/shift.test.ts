import { expect, test } from "bun:test";

import { isDayShift } from "../src/shift";

test("the day shift runs from 8:00 to 16:30 German time, in winter and in summer", () => {
	const cases: [string, boolean][] = [
		["2026-12-24T06:59:59Z", false],
		["2026-12-24T07:00:00Z", true],
		["2026-12-24T15:29:59Z", true],
		["2026-12-24T15:30:00Z", false],
		["2026-07-01T05:59:59Z", false],
		["2026-07-01T06:00:00Z", true],
		["2026-07-01T14:29:59Z", true],
		["2026-07-01T14:30:00Z", false],
		["2026-12-23T23:10:00Z", false],
	];
	for (const [time, day] of cases) {
		expect([time, isDayShift(new Date(time))]).toEqual([time, day]);
	}
});
