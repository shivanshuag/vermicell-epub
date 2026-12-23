// Display equations typeset by pdflatex (Computer Modern) and read back glyph by glyph, as
// the pdf.js glyph walk gives them (W-1730): page points, moved near the origin. The TeX each
// was set from is beside it.

import type { EquationLayout } from "../src/math/equation-layout.ts";

export const EQUATION_LAYOUTS: Record<string, { tex: string; layout: EquationLayout }> = {
  fraction: {
    tex: "\\frac{a+b}{c}",
    layout: {
      glyphs: [
        { x0: 10, x1: 15.27, baseline: 20, size: 9.96, font: "CMMI10", text: "a" },
        { x0: 17.48, x1: 25.23, baseline: 20, size: 9.96, font: "CMR10", text: "+" },
        { x0: 27.44, x1: 31.72, baseline: 20, size: 9.96, font: "CMMI10", text: "b" },
        { x0: 18.7, x1: 23.01, baseline: 33.57, size: 9.96, font: "CMMI10", text: "c" },
      ],
      rules: [{ x0: 10, x1: 31.72, y: 24.25, thickness: 0.4 }],
    },
  },
  scripts: {
    tex: "x_i^2 + y_{j}",
    layout: {
      glyphs: [
        { x0: 10, x1: 15.69, baseline: 24.11, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 15.69, x1: 19.67, baseline: 20, size: 6.97, font: "CMR7", text: "2" },
        { x0: 15.69, x1: 18.51, baseline: 26.58, size: 6.97, font: "CMMI7", text: "i" },
        { x0: 22.38, x1: 30.13, baseline: 24.11, size: 9.96, font: "CMR10", text: "+" },
        { x0: 32.34, x1: 37.22, baseline: 24.11, size: 9.96, font: "CMMI10", text: "y" },
        { x0: 37.22, x1: 40.52, baseline: 25.61, size: 6.97, font: "CMMI7", text: "j" },
      ],
      rules: [],
    },
  },
  root: {
    tex: "\\sqrt{x+1} = \\sqrt[3]{y}",
    layout: {
      glyphs: [
        { x0: 10, x1: 18.3, baseline: 20, size: 9.96, font: "CMSY10", text: "√" },
        { x0: 18.3, x1: 24, baseline: 28.31, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 26.21, x1: 33.96, baseline: 28.31, size: 9.96, font: "CMR10", text: "+" },
        { x0: 36.17, x1: 41.15, baseline: 28.31, size: 9.96, font: "CMR10", text: "1" },
        { x0: 43.92, x1: 51.67, baseline: 28.31, size: 9.96, font: "CMR10", text: "=" },
        { x0: 57.2, x1: 60.59, baseline: 25.54, size: 4.98, font: "CMR5", text: "3" },
        { x0: 55.06, x1: 63.36, baseline: 21.62, size: 9.96, font: "CMSY10", text: "√" },
        { x0: 63.36, x1: 68.25, baseline: 28.31, size: 9.96, font: "CMMI10", text: "y" },
      ],
      rules: [
        { x0: 18.3, x1: 41.15, y: 19.8, thickness: 0.4 },
        { x0: 63.36, x1: 68.6, y: 21.42, thickness: 0.4 },
      ],
    },
  },
  accent: {
    tex: "\\hat{x} + \\bar{y}",
    layout: {
      glyphs: [
        { x0: 10.63, x1: 15.61, baseline: 20, size: 9.96, font: "CMR10", text: "ˆ" },
        { x0: 10, x1: 15.69, baseline: 20, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 17.91, x1: 25.66, baseline: 20, size: 9.96, font: "CMR10", text: "+" },
        { x0: 28.56, x1: 33.54, baseline: 20, size: 9.96, font: "CMR10", text: "¯" },
        { x0: 27.87, x1: 32.75, baseline: 20, size: 9.96, font: "CMMI10", text: "y" },
      ],
      rules: [],
    },
  },
  sum: {
    tex: "\\sum_{k=1}^{n} k",
    layout: {
      glyphs: [
        { x0: 14.78, x1: 19.71, baseline: 20, size: 6.97, font: "CMMI7", text: "n" },
        {
          x0: 10.05,
          x1: 24.44,
          baseline: 22.99,
          size: 9.96,
          font: "CMEX10",
          text: "",
          name: "summationdisplay",
        },
        { x0: 10, x1: 14.24, baseline: 44.44, size: 6.97, font: "CMMI7", text: "k" },
        { x0: 14.4, x1: 20.52, baseline: 44.44, size: 6.97, font: "CMR7", text: "=" },
        { x0: 20.52, x1: 24.49, baseline: 44.44, size: 6.97, font: "CMR7", text: "1" },
        { x0: 26.15, x1: 31.34, baseline: 32.45, size: 9.96, font: "CMMI10", text: "k" },
      ],
      rules: [],
    },
  },
  aligned: {
    tex: "\\begin{aligned} f(x) &= x^2 \\\\ &= x \\cdot x \\end{aligned}",
    layout: {
      glyphs: [
        { x0: 10, x1: 14.88, baseline: 24.11, size: 9.96, font: "CMMI10", text: "f" },
        { x0: 15.95, x1: 19.82, baseline: 24.11, size: 9.96, font: "CMR10", text: "(" },
        { x0: 19.82, x1: 25.52, baseline: 24.11, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 25.52, x1: 29.39, baseline: 24.11, size: 9.96, font: "CMR10", text: ")" },
        { x0: 32.16, x1: 39.91, baseline: 24.11, size: 9.96, font: "CMR10", text: "=" },
        { x0: 42.68, x1: 48.37, baseline: 24.11, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 48.37, x1: 52.34, baseline: 20, size: 6.97, font: "CMR7", text: "2" },
        { x0: 32.16, x1: 39.91, baseline: 39.06, size: 9.96, font: "CMR10", text: "=" },
        { x0: 42.68, x1: 48.37, baseline: 39.06, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 50.58, x1: 53.35, baseline: 39.06, size: 9.96, font: "CMSY10", text: "·" },
        { x0: 55.57, x1: 61.26, baseline: 39.06, size: 9.96, font: "CMMI10", text: "x" },
      ],
      rules: [],
    },
  },
  matrix: {
    tex: "A = \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
    layout: {
      glyphs: [
        { x0: 10, x1: 17.47, baseline: 34.05, size: 9.96, font: "CMMI10", text: "A" },
        { x0: 20.24, x1: 27.99, baseline: 34.05, size: 9.96, font: "CMR10", text: "=" },
        {
          x0: 30.76,
          x1: 38.09,
          baseline: 20,
          size: 9.96,
          font: "CMEX10",
          text: "",
          name: "parenleftbigg",
        },
        { x0: 38.09, x1: 43.36, baseline: 27.97, size: 9.96, font: "CMMI10", text: "a" },
        { x0: 53.78, x1: 58.05, baseline: 27.97, size: 9.96, font: "CMMI10", text: "b" },
        { x0: 38.57, x1: 42.88, baseline: 39.93, size: 9.96, font: "CMMI10", text: "c" },
        { x0: 53.32, x1: 58.51, baseline: 39.93, size: 9.96, font: "CMMI10", text: "d" },
        {
          x0: 58.5,
          x1: 65.84,
          baseline: 20,
          size: 9.96,
          font: "CMEX10",
          text: "",
          name: "parenrightbigg",
        },
      ],
      rules: [],
    },
  },
  cases: {
    tex: "|x| = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}",
    layout: {
      glyphs: [
        { x0: 10, x1: 12.77, baseline: 37.04, size: 9.96, font: "CMSY10", text: "|" },
        { x0: 12.77, x1: 18.46, baseline: 37.04, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 18.46, x1: 21.23, baseline: 37.04, size: 9.96, font: "CMSY10", text: "|" },
        { x0: 24, x1: 31.74, baseline: 37.04, size: 9.96, font: "CMR10", text: "=" },
        {
          x0: 34.51,
          x1: 42.54,
          baseline: 20,
          size: 9.96,
          font: "CMEX10",
          text: "",
          name: "braceleftBigg",
        },
        { x0: 42.54, x1: 48.23, baseline: 30.24, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 65.95, x1: 71.64, baseline: 30.24, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 74.41, x1: 82.15, baseline: 30.24, size: 9.96, font: "CMSY10", text: "≥" },
        { x0: 84.92, x1: 89.9, baseline: 30.24, size: 9.96, font: "CMR10", text: "0" },
        { x0: 42.54, x1: 50.29, baseline: 44.59, size: 9.96, font: "CMSY10", text: "−" },
        { x0: 50.29, x1: 55.98, baseline: 44.59, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 65.94, x1: 71.64, baseline: 44.59, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 74.41, x1: 82.16, baseline: 44.59, size: 9.96, font: "CMMI10", text: "<" },
        { x0: 84.92, x1: 89.9, baseline: 44.59, size: 9.96, font: "CMR10", text: "0" },
      ],
      rules: [],
    },
  },
  greek: {
    tex: "\\phi + \\varphi",
    layout: {
      glyphs: [
        { x0: 10, x1: 15.94, baseline: 20, size: 9.96, font: "CMMI10", text: "ϕ" },
        { x0: 18.15, x1: 25.9, baseline: 20, size: 9.96, font: "CMR10", text: "+" },
        { x0: 28.11, x1: 34.63, baseline: 20, size: 9.96, font: "CMMI10", text: "φ" },
      ],
      rules: [],
    },
  },
  negation: {
    tex: "a \\neq b, \\; x \\notin S",
    layout: {
      glyphs: [
        { x0: 10, x1: 15.27, baseline: 20, size: 9.96, font: "CMMI10", text: "a" },
        {
          x0: 18.03,
          x1: 18.03,
          baseline: 20,
          size: 9.96,
          font: "CMSY10",
          text: "",
          name: "negationslash",
        },
        { x0: 18.03, x1: 25.78, baseline: 20, size: 9.96, font: "CMR10", text: "=" },
        { x0: 28.55, x1: 32.83, baseline: 20, size: 9.96, font: "CMMI10", text: "b" },
        { x0: 32.83, x1: 35.59, baseline: 20, size: 9.96, font: "CMMI10", text: "," },
        { x0: 40.02, x1: 45.71, baseline: 20, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 49.59, x1: 54.57, baseline: 20, size: 9.96, font: "CMMI10", text: "/" },
        { x0: 48.48, x1: 55.12, baseline: 20, size: 9.96, font: "CMSY10", text: "∈" },
        { x0: 57.89, x1: 64, baseline: 20, size: 9.96, font: "CMMI10", text: "S" },
      ],
      rules: [],
    },
  },
  arrow: {
    tex: "x \\longrightarrow y",
    layout: {
      glyphs: [
        { x0: 10, x1: 15.69, baseline: 20, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 18.46, x1: 26.21, baseline: 20, size: 9.96, font: "CMSY10", text: "−" },
        { x0: 24.55, x1: 34.51, baseline: 20, size: 9.96, font: "CMSY10", text: "→" },
        { x0: 37.28, x1: 42.16, baseline: 20, size: 9.96, font: "CMMI10", text: "y" },
      ],
      rules: [],
    },
  },
  blackboard: {
    tex: "x \\in \\mathbb{R}",
    layout: {
      glyphs: [
        { x0: 10, x1: 15.69, baseline: 20, size: 9.96, font: "CMMI10", text: "x" },
        { x0: 18.46, x1: 25.1, baseline: 20, size: 9.96, font: "CMSY10", text: "∈" },
        { x0: 27.87, x1: 35.06, baseline: 20, size: 9.96, font: "MSBM10", text: "R" },
      ],
      rules: [],
    },
  },
};
