export interface PortionProfile {
  key: 'fruit' | 'veg' | 'carb' | 'protein' | 'fat';
  label: string;
  measure: string;
  handUnit: string;
  handPerServing: number;
  c: number;
  p: number;
  f: number;
}

export interface DairyWheyPreset {
  id: string;
  label: string;
  unit: string;
  p: number;
  c: number;
  f: number;
}

export interface NutritionConfig {
  gender: 'male' | 'female';
  age: number;
  heightCm: number;
  weightKg: number;
  ffmKg: number;
  goal: 'cut' | 'recomp' | 'bulk';
  pal: number;
  targetFFMI: number;
  targetBF: number;
  proteinFactor: number;
  carbFactor: number;
  fatFactor: number;
  trainingHours: number;
  stepsTarget: string;
  fruitServings: number;
  vegServings: number;
  dairyPresetId: string;
  dairyServings: number;
  dairyCustomP: number;
  dairyCustomC: number;
  dairyCustomF: number;
  roundingStep: 0.5 | 0.1;
  mealModeId: '3_std' | '4_pm' | '4_am' | '2_if';
  updatedAt: string;
  updatedAtMs?: number;
}

export const PORTION_PROFILES: Record<'fruit' | 'veg' | 'carb' | 'protein' | 'fat', PortionProfile>;
export const DAIRY_WHEY_PRESETS: DairyWheyPreset[];
export const PAL_OPTIONS: Array<{ value: number; label: string }>;
export const GOAL_OPTIONS: Array<{ value: 'cut' | 'recomp' | 'bulk'; label: string; defaultCarb: number; defaultProtein: number; defaultFat: number }>;
export const STEPS_OPTIONS: string[];
export const MEAL_MODES: Array<{ id: '3_std' | '4_pm' | '4_am' | '2_if'; label: string; slots: Array<{ id: string; icon: string; name: string; ratio: Record<string, number> }> }>;

export function createDefaultNutritionConfig(): NutritionConfig;
export function roundServing(val: number, step?: number): number;
export function computeBodyMetrics(config: NutritionConfig): Record<string, unknown>;
export function computeMacroTargets(config: NutritionConfig, bodyMetrics: Record<string, unknown>): Record<string, unknown>;
export function computeAutoPortions(config: NutritionConfig, targets: Record<string, unknown>): Record<string, unknown>;
export function distributeMeals(config: NutritionConfig, autoPortions: Record<string, unknown>): Array<Record<string, unknown>>;
export function buildMealPlanSheetCells(tabName: string, clientName: string, config: NutritionConfig, bodyMetrics: Record<string, unknown>, targets: Record<string, unknown>, autoPortions: Record<string, unknown>, meals: Array<Record<string, unknown>>): Array<{ rangeA1: string; value: string }>;
export function stepsOptionToNumber(stepsOption: string): number;
export function loadConfig(clientId?: string): NutritionConfig;
export function saveConfig(clientId?: string, config?: Partial<NutritionConfig>): Promise<NutritionConfig>;
export function getDailyPlan(clientId?: string, overrideConfig?: Partial<NutritionConfig> | null): Record<string, unknown>;
