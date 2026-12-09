"use client";

const encodeUint8ArrayToBase64 = (data: Uint8Array): string => {
	const chunkSize = 8192;
	const chunks: string[] = [];

	for (let i = 0; i < data.length; i += chunkSize) {
		const chunk = data.subarray(i, i + chunkSize);
		chunks.push(String.fromCodePoint(...chunk));
	}

	return btoa(chunks.join(""));
};

export const blobToBase64 = async (blob: Blob): Promise<string> => {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	return encodeUint8ArrayToBase64(bytes);
};
