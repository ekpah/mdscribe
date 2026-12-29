"use client";

import { useState, useSyncExternalStore } from "react";

/** The inline field being edited, in the text or in a tag's details. */
const getEditedField = () => {
	const active = document.activeElement;
	return active instanceof HTMLInputElement &&
		active.closest("[data-markdoc-input], [data-inline-panel]")
		? active
		: null;
};
const subscribeToFocus = (onChange: () => void) => {
	document.addEventListener("focusin", onChange);
	document.addEventListener("focusout", onChange);
	return () => {
		document.removeEventListener("focusin", onChange);
		document.removeEventListener("focusout", onChange);
	};
};
const getServerField = () => null;

/**
 * While a field is edited, tags show what they showed when its editing began,
 * so the line does not move with each keystroke. Leaving the field, also to
 * another one, shows the current value.
 */
export const useLayoutValue = <T>(value: T): T => {
	const editing = useSyncExternalStore<Element | null>(
		subscribeToFocus,
		getEditedField,
		getServerField,
	);
	const [snapshot, setSnapshot] = useState({ editing, value });
	if (snapshot.editing !== editing) {
		setSnapshot({ editing, value });
		return value;
	}
	return editing ? snapshot.value : value;
};
