// Dedicated Auto-Italic Foreign Terms Engine (Pedoman UPI 2024 hlm. 29)
// Supports multi-word academic/tech/data-science/finance phrases + single foreign terms + user custom list.

export const FOREIGN_PHRASES = [
  // Academic & Research
  'World Class University', 'project-based learning', 'problem-based learning',
  'inquiry-based learning', 'discovery learning', 'blended learning', 'hybrid learning',
  'mobile learning', 'distance learning', 'learning management system', 'flipped classroom',
  'critical thinking', 'creative thinking', 'problem solving', 'decision making',
  'higher order thinking skills', 'computational thinking', 'self-efficacy', 'self-esteem',
  'self-regulated learning', 'self-plagiarism', 'literature review', 'systematic review',
  'scoping review', 'narrative review', 'meta-analysis', 'case study', 'action research',
  'mixed methods', 'grounded theory', 'focus group discussion', 'in-depth interview',
  'purposive sampling', 'random sampling', 'snowball sampling', 'stratified sampling',
  'cluster sampling', 'control group', 'experimental group', 'quasi-experimental',
  'pre-experimental', 'true experimental', 'one-group pretest-posttest', 'coaching clinic',
  'position paper', 'policy brief', 'book chapter', 'full paper', 'short paper',
  'extended abstract', 'demo paper', 'impact factor', 'log book', 'copy paste',
  'soft skill', 'hard skill', 'best practice', 'vulnerable space', 'ethical statement',
  'similarity check', 'p-value', 't-test', 'chi-square', 'post-hoc',
  // Machine Learning, Data Science, & Computer Science
  'machine learning', 'deep learning', 'artificial intelligence', 'supervised learning',
  'unsupervised learning', 'reinforcement learning', 'natural language processing',
  'computer vision', 'data mining', 'data science', 'data warehouse', 'business intelligence',
  'logistic regression', 'linear regression', 'random forest', 'decision tree',
  'support vector machine', 'gradient boosting', 'naive bayes', 'k-nearest neighbors',
  'neural network', 'convolutional neural network', 'recurrent neural network',
  'platt scaling', 'isotonic regression', 'expected calibration error', 'maximum calibration error',
  'brier score', 'log loss', 'cross-validation', 'k-fold cross-validation', 'confusion matrix',
  'feature engineering', 'feature selection', 'feature importance', 'imbalanced data',
  'class imbalance', 'credit scoring', 'churn prediction', 'customer churn', 'customer retention',
  'area under curve', 'true positive', 'false positive', 'true negative', 'false negative',
  'grid search', 'random search', 'bayesian optimization', 'train-test split', 'learning rate',
  'batch size', 'activation function', 'loss function', 'prompt engineering', 'fine-tuning',
  'zero-shot', 'few-shot', 'time series', 'augmented reality', 'virtual reality',
  'internet of things', 'cloud computing', 'big data', 'open source', 'user experience',
  'user interface', 'buy now pay later', 'e-wallet', 'mobile banking', 'digital banking',
  'financial technology', 'supply chain', 'e-commerce', 'social media', 'search engine',
  'early warning', 'early warning system', 'risk management', 'credit risk', 'non-performing loan',
];

export const FOREIGN_WORDS = [
  // General tech & digital
  'online', 'offline', 'e-learning', 'framework', 'feedback', 'software', 'hardware',
  'website', 'webpage', 'database', 'dataset', 'smartphone', 'platform', 'interface',
  'dashboard', 'prototype', 'workflow', 'stakeholder', 'benchmark', 'gamification',
  'pretest', 'posttest', 'treatment', 'scoring', 'coding', 'outlier', 'sampling',
  'sample', 'random', 'workshop', 'background', 'output', 'input', 'outcome',
  'download', 'upload', 'update', 'upgrade', 'browser', 'server', 'client',
  'cloud', 'network', 'wireless', 'bluetooth', 'streaming', 'podcast', 'webinar',
  'burnout', 'engagement', 'mindset', 'resilience', 'well-being', 'literacy',
  'numeracy', 'scaffolding', 'mastery', 'rubric', 'portfolio', 'assessment',
  'remedial', 'enrichment', 'onboarding', 'retention', 'dropout', 'turnover',
  'startup', 'marketplace', 'fintech', 'branding', 'marketing', 'merchant',
  'positioning', 'targeting', 'segmenting', 'endorsement', 'influencer', 'content',
  'creator', 'viral', 'trending', 'hashtag', 'caption', 'headline', 'storytelling',
  'research', 'review', 'draft', 'layout', 'template', 'font', 'margin', 'spacing',
  'heading', 'footer', 'header', 'hyperlink', 'bookmark', 'screenshot', 'printout',
  'softfile', 'hardfile', 'hardcopy', 'softcopy', 'handout', 'worksheet', 'logbook',
  // ML, Statistics & Finance terms
  'xgboost', 'lightgbm', 'catboost', 'churn', 'threshold', 'overfitting', 'underfitting',
  'hyperparameter', 'baseline', 'pipeline', 'classifier', 'ensemble', 'clustering',
  'bagging', 'boosting', 'pruning', 'holdout', 'bootstrap', 'precision', 'recall',
  'f1-score', 'roc-auc', 'auc-roc', 'smote', 'calibration', 'uncalibrated', 'calibrated',
  'paylater', 'default', 'backend', 'frontend', 'fullstack', 'deployment', 'scalability',
  'latency', 'throughput', 'embedding', 'tokenization', 'transformer', 'backpropagation',
  'epoch', 'regressor', 'predictor', 'label', 'ground-truth',
];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ALL_TERMS = [...FOREIGN_PHRASES, ...FOREIGN_WORDS].sort((a, b) => b.length - a.length);
const FOREIGN_REGEX = new RegExp(`(?<![A-Za-zÀ-ÿ*-])(${ALL_TERMS.map(escapeRegex).join('|')})(?![A-Za-zÀ-ÿ*-])`, 'gi');

/**
 * Automatically wraps recognized foreign terms/phrases in *...*
 * Skips tokens [@ref:...], [@xref:...], **bold**, and already-italicized *...* spans.
 */
export function autoItalicizeForeign(text, customForeign = [], excludeWords = []) {
  if (!text) return '';
  const excludeSet = new Set((excludeWords || []).map((w) => w.toLowerCase()));

  let regex = FOREIGN_REGEX;
  const cleanCustom = (customForeign || []).map((s) => s.trim()).filter(Boolean);
  if (cleanCustom.length) {
    const merged = [...ALL_TERMS, ...cleanCustom].sort((a, b) => b.length - a.length);
    regex = new RegExp(`(?<![A-Za-zÀ-ÿ*-])(${merged.map(escapeRegex).join('|')})(?![A-Za-zÀ-ÿ*-])`, 'gi');
  }

  const protectedRe = /(\[@(?:ref|xref):[^\]]+\]|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts = text.split(protectedRe);

  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(regex, (match) => {
        if (excludeSet.has(match.toLowerCase())) return match;
        return `*${match}*`;
      });
    })
    .join('');
}
