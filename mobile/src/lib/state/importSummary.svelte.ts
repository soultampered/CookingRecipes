// STO-154: what the last import added, shown (optionally) on the recipe it opened.
export interface ImportSummary {
	recipeId: string;
	created: { _id: string; name: string }[];
	notAdded: string[];
}

class ImportSummaryState {
	current = $state<ImportSummary | null>(null);
}

export const importSummary = new ImportSummaryState();
