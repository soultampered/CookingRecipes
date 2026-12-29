import { apiFetch } from './client';
import type { FeatureKey } from '#lib/features.ts';

export function getFeatures() {
	return apiFetch<{ enabled: FeatureKey[] }>('/features');
}
