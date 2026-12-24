import { registerPlugin } from '@capacitor/core';

// Local plugin (ios/App/App/RecipePrintPlugin.swift, android .../RecipePrintPlugin.java):
// opens the OS print dialog, which also offers Save / Share as PDF. Rejects "cancelled".
export interface RecipePrintPlugin {
	print(options: {
		html: string;
		jobName: string;
		// iPad popover anchor, in web view points.
		anchor?: { x: number; y: number; width: number; height: number };
	}): Promise<void>;
}

export const RecipePrint = registerPlugin<RecipePrintPlugin>('RecipePrint');
