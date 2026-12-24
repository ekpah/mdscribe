import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { useId, useState } from "react";
import type { ComponentProps, ReactNode } from "react";

/** A required input with its label and hint. */
export const Field = ({
	hint,
	label,
	...input
}: ComponentProps<typeof Input> & { hint?: string; label: string }) => {
	const id = useId();
	return (
		<div className="flex flex-col gap-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Input aria-describedby={hint && `${id}-hint`} id={id} required {...input} />
			{hint ? (
				<p className="text-muted-foreground text-xs" id={`${id}-hint`}>
					{hint}
				</p>
			) : null}
		</div>
	);
};

/** A form that shows the error `onSubmit` returns above its buttons and waits while it runs. */
export const Form = ({
	buttons,
	children,
	onSubmit,
}: {
	buttons: (pending: boolean) => ReactNode;
	children: ReactNode;
	onSubmit: (value: (name: string) => string, form: HTMLFormElement) => Promise<string | null>;
}) => {
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={async (event) => {
				event.preventDefault();
				const form = event.currentTarget;
				const data = new FormData(form);
				setPending(true);
				setError(null);
				setError(await onSubmit((name) => String(data.get(name) ?? ""), form));
				setPending(false);
			}}
		>
			{children}
			{error ? (
				<p className="text-destructive text-sm" role="alert">
					{error}
				</p>
			) : null}
			{buttons(pending)}
		</form>
	);
};
