/**
 * Converts plain-text math expressions (e.g. "2^2", "x_1 + y^2", "sqrt(x)", "(a+b)/c")
 * into clean LaTeX for KaTeX rendering, while preserving raw LaTeX if already written.
 */
export function plainMathToLatex(input) {
  let s = (input || '').trim();
  if (!s) return '';

  // If user already wrote LaTeX commands (e.g. \frac, \sum, \bar), keep as-is
  // only normalizing multi-char bare exponents like ^12 -> ^{12}
  if (/\\[a-zA-Z]+/.test(s)) {
    return s
      .replace(/\^\(([^()]+)\)/g, '^{$1}')
      .replace(/_\(([^()]+)\)/g, '_{$1}')
      .replace(/\^(-?[A-Za-z0-9]+)/g, '^{$1}')
      .replace(/_([A-Za-z0-9]+)/g, '_{$1}');
  }

  // 1. sqrt(...) or akar(...) -> \sqrt{...}
  s = s.replace(/\b(?:sqrt|akar)\s*\(([^()]+)\)/gi, '\\sqrt{$1}');

  // 2. Parenthesized or simple fractions: (a+b)/(c+d), (a+b)/n, a/b
  s = s.replace(/\(([^()]+)\)\s*\/\s*\(([^()]+)\)/g, '\\frac{$1}{$2}');
  s = s.replace(/\(([^()]+)\)\s*\/\s*([A-Za-z0-9_.^]+)/g, '\\frac{$1}{$2}');
  s = s.replace(/([A-Za-z0-9_.^]+)\s*\/\s*\(([^()]+)\)/g, '\\frac{$1}{$2}');
  s = s.replace(/([A-Za-z0-9_.^]+)\s*\/\s*([A-Za-z0-9_.^]+)/g, '\\frac{$1}{$2}');

  // 3. Exponents & subscripts: 2^2 -> 2^{2}, x^(n+1) -> x^{n+1}, x_1 -> x_{1}
  s = s.replace(/\^\(([^()]+)\)/g, '^{$1}');
  s = s.replace(/_\(([^()]+)\)/g, '_{$1}');
  s = s.replace(/\^(-?[A-Za-z0-9]+)/g, '^{$1}');
  s = s.replace(/_([A-Za-z0-9]+)/g, '_{$1}');

  // 4. Operators & relations
  s = s
    .replace(/<=/g, ' \\le ')
    .replace(/>=/g, ' \\ge ')
    .replace(/!=/g, ' \\ne ')
    .replace(/\+-/g, ' \\pm ')
    .replace(/->/g, ' \\to ')
    .replace(/\s+\*\s+/g, ' \\times ');

  // 5. Common Greek / math words
  const words = {
    sum: '\\sum',
    sigma: '\\sigma',
    alpha: '\\alpha',
    beta: '\\beta',
    gamma: '\\gamma',
    delta: '\\delta',
    theta: '\\theta',
    lambda: '\\lambda',
    mu: '\\mu',
    pi: '\\pi',
    infinity: '\\infty',
  };
  s = s.replace(/\b(sum|sigma|alpha|beta|gamma|delta|theta|lambda|mu|pi|infinity)\b/gi, (m) => words[m.toLowerCase()] || m);

  return s.replace(/\s{2,}/g, ' ').trim();
}
