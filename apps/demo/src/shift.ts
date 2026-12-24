const clock = new Intl.DateTimeFormat("de-DE", {
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	timeZone: "Europe/Berlin",
});

/** Day shift runs from 8:00 to 16:30 in Germany, whatever time zone the server is set to. */
export const isDayShift = (now: Date): boolean => {
	const time = clock.format(now);
	return time >= "08:00" && time < "16:30";
};
