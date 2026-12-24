import {
  parseSafeNumberParam,
  parseSafeEnumParam,
  parseSafeListParam,
  parseSafeJsonParam,
  parseLifePlanShareParams,
  safeJsonForScript,
  sanitizeLifePlanStoredData,
} from './url-params-core.mjs';

export interface SafeNumberParamOptions {
  min: number;
  max: number;
  integer?: boolean;
  decimals?: number;
}

export interface LifePlanAllowedEnums {
  families: string[];
  loanCategories: string[];
  whatIfKeys: string[];
}

export {
  parseSafeNumberParam,
  parseSafeEnumParam,
  parseSafeListParam,
  parseSafeJsonParam,
  parseLifePlanShareParams,
  safeJsonForScript,
  sanitizeLifePlanStoredData,
};
