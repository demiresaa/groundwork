import * as actionlint from './actionlint.mjs';
import * as biome from './biome.mjs';
import * as buf from './buf.mjs';
import * as eslint from './eslint.mjs';
import * as gitleaks from './gitleaks.mjs';
import * as golangci from './golangci-lint.mjs';
import * as squawk from './squawk.mjs';
import * as swiftlint from './swiftlint.mjs';

export const CHECKS = [squawk, golangci, biome, eslint, swiftlint, buf, actionlint, gitleaks];
