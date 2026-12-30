export type Step = { action: string; selector: string; value: string; repeat: number; when: string }
export type Plan = { site: string; name: string; steps: Step[] }
export const actions: string[]
export function validate(input: unknown): Plan
