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
}

export interface BodyMetricsResult {
  bmr: number;
  bmrFormula: string;
  tdee: number;
  currentFFMI: number;
  currentBF: number;
  idw: number;
  idwMethod: string;
  targetFFM: number;
  targetBF: number;
  hasInBody: boolean;
}

export interface MacroTargetsResult {
  proteinBaseLabel: string;
  proteinG: number;
  carbG: number;
  fatG: number;
  proteinKcal: number;
  carbKcal: number;
  fatKcal: number;
  proteinPct: number;
  carbPct: number;
  fatPct: number;
  totalKcal: number;
  tdeeDiffKcal: number;
  tdeeDiffPct: number;
  waterMinL: number;
  waterMaxL: number;
}

export interface AutoPortionsResult {
  servings: {
    fruit: number;
    veg: number;
    dairy: number;
    carb: number;
    protein: number;
    fat: number;
  };
  actual: {
    proteinG: number;
    carbG: number;
    fatG: number;
    totalKcal: number;
  };
  matchPct: {
    kcal: number;
    protein: number;
    carb: number;
    fat: number;
  };
  isMatched: boolean;
}

export interface MealPlanItem {
  id: string;
  icon: string;
  name: string;
  kcal: number;
  servings: {
    carb: number;
    protein: number;
    fat: number;
    fruit: number;
    veg: number;
    dairy: number;
  };
  handPortions?: {
    carb: number;
    protein: number;
    fat: number;
    veggie: number;
    fruit: number;
    dairy: number;
  };
  dairyUnit?: string;
  handItems: string[];
  summaryLine: string;
}

export const PORTION_PROFILES: Record<'fruit' | 'veg' | 'carb' | 'protein' | 'fat', PortionProfile>;
export const DAIRY_WHEY_PRESETS: DairyWheyPreset[];
export const PAL_OPTIONS: Array<{ value: number; label: string }>;
export const GOAL_OPTIONS: Array<{
  value: 'cut' | 'recomp' | 'bulk';
  label: string;
  defaultCarb: number;
  defaultProtein: number;
  defaultFat: number;
}>;
export const STEPS_OPTIONS: string[];
export const MEAL_MODES: Array<{
  id: '3_std' | '4_pm' | '4_am' | '2_if';
  label: string;
  slots: Array<{
    id: string;
    icon: string;
    name: string;
    ratio: { carb: number; protein: number; fat: number; fruit: number; veg: number; dairy: number };
  }>;
}>;

export function createDefaultNutritionConfig(): NutritionConfig;
export function roundServing(val: number, step?: number): number;
export function computeBodyMetrics(config: NutritionConfig): BodyMetricsResult;
export function computeMacroTargets(
  config: NutritionConfig,
  bodyMetrics: BodyMetricsResult
): MacroTargetsResult;
export function computeAutoPortions(
  config: NutritionConfig,
  targets: MacroTargetsResult
): AutoPortionsResult;
export function distributeMeals(
  config: NutritionConfig,
  autoPortions: AutoPortionsResult
): MealPlanItem[];
export function buildMealPlanSheetCells(
  tabName: string,
  clientName: string,
  config: NutritionConfig,
  bodyMetrics: BodyMetricsResult,
  targets: MacroTargetsResult,
  autoPortions: AutoPortionsResult,
  meals: MealPlanItem[]
): Array<{ rangeA1: string; value: string }>;
export function stepsOptionToNumber(stepsOption: string): number;
export function loadConfig(clientId?: string): NutritionConfig;
export function saveConfig(clientId: string | undefined, config: Partial<NutritionConfig>): NutritionConfig;
export function getDailyPlan(clientId?: string, overrideConfig?: Partial<NutritionConfig>): {
  source: string;
  label: string;
  config: NutritionConfig;
  bodyMetrics: BodyMetricsResult;
  targets: MacroTargetsResult;
  autoPortions: AutoPortionsResult;
  rawMeals: MealPlanItem[];
  waterTargetL: number;
  waterMinL: number;
  waterMaxL: number;
  stepsTargetLabel: string;
  stepsTarget: number;
  meals: Array<{
    id: string;
    icon: string;
    name: string;
    subtitle: string;
    kcal: number;
    dairyUnit?: string;
    portions: { protein: number; carb: number; veggie: number; fat: number; fruit: number; dairy: number };
    handItems: string[];
    summaryLine: string;
  }>;
};
