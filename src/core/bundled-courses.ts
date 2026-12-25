// Bundled flagship showcase courses shipped in examples/courses/ (course/2 format).
// Static new URL(..., import.meta.url) entries allow Node to read from disk while Vite bundles
// them as lazy-fetched static assets in the Serverless Web Edition and Capacitor mobile apps.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EtudeError } from "./errors.ts";
import type { Etude } from "./engine.ts";
import {
  courseMediaMime,
  coursesFor,
  deriveCourseV2Lessons,
  type CourseMediaAsset,
  type CoursePackage,
  type CourseV2Manifest,
  type InstalledCourse,
} from "./courses.ts";

export interface BundledCourseSummary {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  subject: string;
  level: string;
  icon: string;
  accent: string;
  cover?: string;
  tags: string[];
  estimatedMinutes: number;
  unitCount: number;
  lessonCount: number;
  deckCount: number;
  version: string;
  installed: boolean;
  available: boolean;
}

interface BundledCourseEntry {
  id: string;
  fallback: Omit<BundledCourseSummary, "installed" | "available">;
  manifestUrl: URL;
  media: Record<string, URL>;
}

const REGISTRY: readonly BundledCourseEntry[] = [
  {
    id: "calculus-1",
    fallback: {
      id: "calculus-1",
      name: "Calculus I",
      subtitle: "From Completeness and Limits to Derivatives, Integration, Differential Equations, and Power Series",
      description:
        "A complete, first-principles single-variable calculus course built to replace a university textbook — covering real completeness, limits, derivatives, optimization, Riemann integration, integration techniques, solids of revolution, differential equations, Taylor polynomials, and infinite series.",
      subject: "Mathematics",
      level: "University · First-Year",
      icon: "∫",
      accent: "#7db0b3",
      cover: "cover.webp",
      tags: ["calculus", "mathematics", "analysis", "derivatives", "integrals", "series", "stem"],
      estimatedMinutes: 720,
      unitCount: 8,
      lessonCount: 24,
      deckCount: 8,
      version: "2.0.0",
    },
    manifestUrl: new URL("../../examples/courses/calculus-1/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/calculus-1/media/cover.webp", import.meta.url),
      "fig-archimedes-slices.webp": new URL("../../examples/courses/calculus-1/media/fig-archimedes-slices.webp", import.meta.url),
      "fig-limits-motion.webp": new URL("../../examples/courses/calculus-1/media/fig-limits-motion.webp", import.meta.url),
      "fig-secant-tangent.webp": new URL("../../examples/courses/calculus-1/media/fig-secant-tangent.webp", import.meta.url),
      "fig-nature-optima.webp": new URL("../../examples/courses/calculus-1/media/fig-nature-optima.webp", import.meta.url),
      "fig-ftc-mirror.webp": new URL("../../examples/courses/calculus-1/media/fig-ftc-mirror.webp", import.meta.url),
      "fig-calc-techniques.webp": new URL("../../examples/courses/calculus-1/media/fig-calc-techniques.webp", import.meta.url),
      "fig-calc-volumes.webp": new URL("../../examples/courses/calculus-1/media/fig-calc-volumes.webp", import.meta.url),
      "fig-calc-series.webp": new URL("../../examples/courses/calculus-1/media/fig-calc-series.webp", import.meta.url),
      "limits-approaching.mp4": new URL("../../examples/courses/calculus-1/media/limits-approaching.mp4", import.meta.url),
      "limits-approaching.webp": new URL("../../examples/courses/calculus-1/media/limits-approaching.webp", import.meta.url),
      "secant-to-tangent.mp4": new URL("../../examples/courses/calculus-1/media/secant-to-tangent.mp4", import.meta.url),
      "secant-to-tangent.webp": new URL("../../examples/courses/calculus-1/media/secant-to-tangent.webp", import.meta.url),
      "derivative-shape.mp4": new URL("../../examples/courses/calculus-1/media/derivative-shape.mp4", import.meta.url),
      "derivative-shape.webp": new URL("../../examples/courses/calculus-1/media/derivative-shape.webp", import.meta.url),
      "ftc-area-derivative.mp4": new URL("../../examples/courses/calculus-1/media/ftc-area-derivative.mp4", import.meta.url),
      "ftc-area-derivative.webp": new URL("../../examples/courses/calculus-1/media/ftc-area-derivative.webp", import.meta.url),
      "calc-integration-parts.mp4": new URL("../../examples/courses/calculus-1/media/calc-integration-parts.mp4", import.meta.url),
      "calc-integration-parts.webp": new URL("../../examples/courses/calculus-1/media/calc-integration-parts.webp", import.meta.url),
      "calc-taylor-approx.mp4": new URL("../../examples/courses/calculus-1/media/calc-taylor-approx.mp4", import.meta.url),
      "calc-taylor-approx.webp": new URL("../../examples/courses/calculus-1/media/calc-taylor-approx.webp", import.meta.url),
    },
  },
  {
    id: "high-school-chemistry",
    fallback: {
      id: "high-school-chemistry",
      name: "General & High School Chemistry",
      subtitle: "From Quantum Orbitals and Molecular Geometry to Thermodynamics, Kinetics, Equilibrium, and Electrochemistry",
      description:
        "A complete chemistry course spanning high school, AP, and introductory university chemistry — from atomic structure, orbitals, bonding, and stoichiometry to gases, thermochemistry, kinetics, dynamic equilibrium, buffers, and electrochemistry.",
      subject: "Chemistry",
      level: "High School · AP & Intro University",
      icon: "⚗",
      accent: "#8cb89f",
      cover: "cover.webp",
      tags: ["chemistry", "science", "stoichiometry", "thermodynamics", "kinetics", "equilibrium", "acids-bases", "electrochemistry"],
      estimatedMinutes: 720,
      unitCount: 8,
      lessonCount: 24,
      deckCount: 8,
      version: "2.0.0",
    },
    manifestUrl: new URL("../../examples/courses/high-school-chemistry/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/high-school-chemistry/media/cover.webp", import.meta.url),
      "fig-proton-alchemy.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-proton-alchemy.webp", import.meta.url),
      "fig-periodic-landscape.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-periodic-landscape.webp", import.meta.url),
      "fig-bond-tugofwar.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-bond-tugofwar.webp", import.meta.url),
      "fig-lavoisier-balance.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-lavoisier-balance.webp", import.meta.url),
      "fig-chem-gases.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-chem-gases.webp", import.meta.url),
      "fig-chem-thermo.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-chem-thermo.webp", import.meta.url),
      "fig-chem-equilibrium.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-chem-equilibrium.webp", import.meta.url),
      "fig-acid-base-spectrum.webp": new URL("../../examples/courses/high-school-chemistry/media/fig-acid-base-spectrum.webp", import.meta.url),
      "bohr-atom-shells.mp4": new URL("../../examples/courses/high-school-chemistry/media/bohr-atom-shells.mp4", import.meta.url),
      "bohr-atom-shells.webp": new URL("../../examples/courses/high-school-chemistry/media/bohr-atom-shells.webp", import.meta.url),
      "ionic-vs-covalent.mp4": new URL("../../examples/courses/high-school-chemistry/media/ionic-vs-covalent.mp4", import.meta.url),
      "ionic-vs-covalent.webp": new URL("../../examples/courses/high-school-chemistry/media/ionic-vs-covalent.webp", import.meta.url),
      "balancing-stoichiometry.mp4": new URL("../../examples/courses/high-school-chemistry/media/balancing-stoichiometry.mp4", import.meta.url),
      "balancing-stoichiometry.webp": new URL("../../examples/courses/high-school-chemistry/media/balancing-stoichiometry.webp", import.meta.url),
      "ph-neutralization.mp4": new URL("../../examples/courses/high-school-chemistry/media/ph-neutralization.mp4", import.meta.url),
      "ph-neutralization.webp": new URL("../../examples/courses/high-school-chemistry/media/ph-neutralization.webp", import.meta.url),
      "chem-gas-kinetics.mp4": new URL("../../examples/courses/high-school-chemistry/media/chem-gas-kinetics.mp4", import.meta.url),
      "chem-gas-kinetics.webp": new URL("../../examples/courses/high-school-chemistry/media/chem-gas-kinetics.webp", import.meta.url),
      "chem-equilibrium-shift.mp4": new URL("../../examples/courses/high-school-chemistry/media/chem-equilibrium-shift.mp4", import.meta.url),
      "chem-equilibrium-shift.webp": new URL("../../examples/courses/high-school-chemistry/media/chem-equilibrium-shift.webp", import.meta.url),
    },
  },
  {
    id: "linear-algebra",
    fallback: {
      id: "linear-algebra",
      name: "Linear Algebra",
      subtitle: "Vector Spaces, Linear Maps, Eigenvalues, Orthogonality, Spectral Theory, and Singular Value Decomposition",
      description:
        "A proof-grade, visually grounded course in linear algebra over real and complex spaces — covering vector spaces, bases, rank-nullity, eigenvalues without determinants, inner products, Gram-Schmidt, the Spectral Theorem, QR/Cholesky, SVD, and canonical forms.",
      subject: "Mathematics",
      level: "University · Core",
      icon: "λ",
      accent: "#6e97d6",
      cover: "cover.webp",
      tags: ["linear-algebra", "mathematics", "matrices", "eigenvalues", "svd", "stem"],
      estimatedMinutes: 640,
      unitCount: 7,
      lessonCount: 21,
      deckCount: 7,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/linear-algebra/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/linear-algebra/media/cover.webp", import.meta.url),
      "fig-la-spaces.webp": new URL("../../examples/courses/linear-algebra/media/fig-la-spaces.webp", import.meta.url),
      "fig-la-basis.webp": new URL("../../examples/courses/linear-algebra/media/fig-la-basis.webp", import.meta.url),
      "fig-la-maps.webp": new URL("../../examples/courses/linear-algebra/media/fig-la-maps.webp", import.meta.url),
      "fig-la-eigen.webp": new URL("../../examples/courses/linear-algebra/media/fig-la-eigen.webp", import.meta.url),
      "fig-la-ortho.webp": new URL("../../examples/courses/linear-algebra/media/fig-la-ortho.webp", import.meta.url),
      "fig-la-spectral.webp": new URL("../../examples/courses/linear-algebra/media/fig-la-spectral.webp", import.meta.url),
      "fig-la-svd.webp": new URL("../../examples/courses/linear-algebra/media/fig-la-svd.webp", import.meta.url),
      "la-linear-transform-basis.mp4": new URL("../../examples/courses/linear-algebra/media/la-linear-transform-basis.mp4", import.meta.url),
      "la-linear-transform-basis.webp": new URL("../../examples/courses/linear-algebra/media/la-linear-transform-basis.webp", import.meta.url),
      "la-eigen-directions.mp4": new URL("../../examples/courses/linear-algebra/media/la-eigen-directions.mp4", import.meta.url),
      "la-eigen-directions.webp": new URL("../../examples/courses/linear-algebra/media/la-eigen-directions.webp", import.meta.url),
      "la-gram-schmidt-proj.mp4": new URL("../../examples/courses/linear-algebra/media/la-gram-schmidt-proj.mp4", import.meta.url),
      "la-gram-schmidt-proj.webp": new URL("../../examples/courses/linear-algebra/media/la-gram-schmidt-proj.webp", import.meta.url),
      "la-svd-geometry.mp4": new URL("../../examples/courses/linear-algebra/media/la-svd-geometry.mp4", import.meta.url),
      "la-svd-geometry.webp": new URL("../../examples/courses/linear-algebra/media/la-svd-geometry.webp", import.meta.url),
    },
  },
  {
    id: "algorithms",
    fallback: {
      id: "algorithms",
      name: "Algorithms & Data Structures",
      subtitle: "Asymptotic Thinking, Sorting, Balanced Trees, Hashing, Graph Search, String Engines, and Intractability",
      description:
        "A complete computer science course in algorithm design and data structures — covering amortized analysis, Union-Find, sorting lower bounds, Red-Black trees, hashing, graph traversals, MSTs, shortest paths, tries, KMP, Huffman compression, dynamic programming, network flow, and NP-completeness.",
      subject: "Computer Science",
      level: "University · Core",
      icon: "⟁",
      accent: "#d48d6a",
      cover: "cover.webp",
      tags: ["algorithms", "data-structures", "computer-science", "graphs", "sorting", "dynamic-programming"],
      estimatedMinutes: 600,
      unitCount: 6,
      lessonCount: 18,
      deckCount: 6,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/algorithms/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/algorithms/media/cover.webp", import.meta.url),
      "fig-algo-foundations.webp": new URL("../../examples/courses/algorithms/media/fig-algo-foundations.webp", import.meta.url),
      "fig-algo-sorting.webp": new URL("../../examples/courses/algorithms/media/fig-algo-sorting.webp", import.meta.url),
      "fig-algo-trees.webp": new URL("../../examples/courses/algorithms/media/fig-algo-trees.webp", import.meta.url),
      "fig-algo-graphs.webp": new URL("../../examples/courses/algorithms/media/fig-algo-graphs.webp", import.meta.url),
      "fig-algo-strings.webp": new URL("../../examples/courses/algorithms/media/fig-algo-strings.webp", import.meta.url),
      "fig-algo-dp-np.webp": new URL("../../examples/courses/algorithms/media/fig-algo-dp-np.webp", import.meta.url),
      "algo-mergesort-quicksort.mp4": new URL("../../examples/courses/algorithms/media/algo-mergesort-quicksort.mp4", import.meta.url),
      "algo-mergesort-quicksort.webp": new URL("../../examples/courses/algorithms/media/algo-mergesort-quicksort.webp", import.meta.url),
      "algo-rbtree-balance.mp4": new URL("../../examples/courses/algorithms/media/algo-rbtree-balance.mp4", import.meta.url),
      "algo-rbtree-balance.webp": new URL("../../examples/courses/algorithms/media/algo-rbtree-balance.webp", import.meta.url),
      "algo-dijkstra-mst.mp4": new URL("../../examples/courses/algorithms/media/algo-dijkstra-mst.mp4", import.meta.url),
      "algo-dijkstra-mst.webp": new URL("../../examples/courses/algorithms/media/algo-dijkstra-mst.webp", import.meta.url),
      "algo-kmp-huffman.mp4": new URL("../../examples/courses/algorithms/media/algo-kmp-huffman.mp4", import.meta.url),
      "algo-kmp-huffman.webp": new URL("../../examples/courses/algorithms/media/algo-kmp-huffman.webp", import.meta.url),
    },
  },
  {
    id: "electromagnetism",
    fallback: {
      id: "electromagnetism",
      name: "Electricity & Magnetism",
      subtitle: "Electrostatics, Potential, Circuits, Relativistic Magnetism, Induction, Maxwell's Equations, and Electromagnetic Waves",
      description:
        "A complete SI-unit university course in classical electromagnetism — from Coulomb's and Gauss's laws, conductors, and RC/RLC circuits to the relativistic origin of magnetism, Faraday induction, all four Maxwell's equations, light waves, and fields inside matter.",
      subject: "Physics",
      level: "University · Core",
      icon: "⚡",
      accent: "#d4a656",
      cover: "cover.webp",
      tags: ["physics", "electromagnetism", "maxwell", "circuits", "waves", "stem"],
      estimatedMinutes: 660,
      unitCount: 7,
      lessonCount: 21,
      deckCount: 7,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/electromagnetism/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/electromagnetism/media/cover.webp", import.meta.url),
      "fig-em-electrostatics.webp": new URL("../../examples/courses/electromagnetism/media/fig-em-electrostatics.webp", import.meta.url),
      "fig-em-potential.webp": new URL("../../examples/courses/electromagnetism/media/fig-em-potential.webp", import.meta.url),
      "fig-em-circuits.webp": new URL("../../examples/courses/electromagnetism/media/fig-em-circuits.webp", import.meta.url),
      "fig-em-magnetism.webp": new URL("../../examples/courses/electromagnetism/media/fig-em-magnetism.webp", import.meta.url),
      "fig-em-induction.webp": new URL("../../examples/courses/electromagnetism/media/fig-em-induction.webp", import.meta.url),
      "fig-em-waves.webp": new URL("../../examples/courses/electromagnetism/media/fig-em-waves.webp", import.meta.url),
      "fig-em-matter.webp": new URL("../../examples/courses/electromagnetism/media/fig-em-matter.webp", import.meta.url),
      "em-gauss-flux.mp4": new URL("../../examples/courses/electromagnetism/media/em-gauss-flux.mp4", import.meta.url),
      "em-gauss-flux.webp": new URL("../../examples/courses/electromagnetism/media/em-gauss-flux.webp", import.meta.url),
      "em-lorentz-relativity.mp4": new URL("../../examples/courses/electromagnetism/media/em-lorentz-relativity.mp4", import.meta.url),
      "em-lorentz-relativity.webp": new URL("../../examples/courses/electromagnetism/media/em-lorentz-relativity.webp", import.meta.url),
      "em-faraday-induction.mp4": new URL("../../examples/courses/electromagnetism/media/em-faraday-induction.mp4", import.meta.url),
      "em-faraday-induction.webp": new URL("../../examples/courses/electromagnetism/media/em-faraday-induction.webp", import.meta.url),
      "em-maxwell-wave.mp4": new URL("../../examples/courses/electromagnetism/media/em-maxwell-wave.mp4", import.meta.url),
      "em-maxwell-wave.webp": new URL("../../examples/courses/electromagnetism/media/em-maxwell-wave.webp", import.meta.url),
    },
  },
  {
    id: "probability",
    fallback: {
      id: "probability",
      name: "Probability & Stochastic Processes",
      subtitle: "Axioms, Bayesian Inference, Random Variables, Transforms, Poisson Processes, Markov Chains, and Limit Theorems",
      description:
        "A complete first-principles course in probability and stochastic modeling — covering Kolmogorov axioms, geometric Bayes' rule, discrete and continuous distributions, convolutions, MGFs, iterated expectation, Poisson arrivals, Markov chains, and the Laws of Large Numbers & Central Limit Theorem.",
      subject: "Probability & Statistics",
      level: "University · Core",
      icon: "ℙ",
      accent: "#a98cd6",
      cover: "cover.webp",
      tags: ["probability", "statistics", "bayes", "markov-chains", "clt", "stochastic-processes"],
      estimatedMinutes: 640,
      unitCount: 7,
      lessonCount: 21,
      deckCount: 7,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/probability/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/probability/media/cover.webp", import.meta.url),
      "fig-prob-axioms.webp": new URL("../../examples/courses/probability/media/fig-prob-axioms.webp", import.meta.url),
      "fig-prob-discrete.webp": new URL("../../examples/courses/probability/media/fig-prob-discrete.webp", import.meta.url),
      "fig-prob-continuous.webp": new URL("../../examples/courses/probability/media/fig-prob-continuous.webp", import.meta.url),
      "fig-prob-convolutions.webp": new URL("../../examples/courses/probability/media/fig-prob-convolutions.webp", import.meta.url),
      "fig-prob-processes.webp": new URL("../../examples/courses/probability/media/fig-prob-processes.webp", import.meta.url),
      "fig-prob-markov.webp": new URL("../../examples/courses/probability/media/fig-prob-markov.webp", import.meta.url),
      "fig-prob-limits.webp": new URL("../../examples/courses/probability/media/fig-prob-limits.webp", import.meta.url),
      "prob-bayes-area.mp4": new URL("../../examples/courses/probability/media/prob-bayes-area.mp4", import.meta.url),
      "prob-bayes-area.webp": new URL("../../examples/courses/probability/media/prob-bayes-area.webp", import.meta.url),
      "prob-pdf-convolution.mp4": new URL("../../examples/courses/probability/media/prob-pdf-convolution.mp4", import.meta.url),
      "prob-pdf-convolution.webp": new URL("../../examples/courses/probability/media/prob-pdf-convolution.webp", import.meta.url),
      "prob-markov-stationary.mp4": new URL("../../examples/courses/probability/media/prob-markov-stationary.mp4", import.meta.url),
      "prob-markov-stationary.webp": new URL("../../examples/courses/probability/media/prob-markov-stationary.webp", import.meta.url),
      "prob-clt-convergence.mp4": new URL("../../examples/courses/probability/media/prob-clt-convergence.mp4", import.meta.url),
      "prob-clt-convergence.webp": new URL("../../examples/courses/probability/media/prob-clt-convergence.webp", import.meta.url),
    },
  },
  {
    id: "deep-learning",
    fallback: {
      id: "deep-learning",
      name: "Deep Learning & Neural Networks",
      subtitle: "From Piecewise Linear Geometry and Backpropagation to ConvNets, Transformers, Diffusion Models, and Deep Learning Theory",
      description:
        "A complete modern course in deep learning from geometric and probabilistic first principles — covering ReLU folding, maximum likelihood losses, SGD/Adam, backpropagation, normalization, ConvNets, ResNets, Transformers & self-attention, GNNs, GANs, Flows, VAEs, Diffusion, RL, and alignment.",
      subject: "Artificial Intelligence",
      level: "University · Core & Applied",
      icon: "◈",
      accent: "#6db5a8",
      cover: "cover.webp",
      tags: ["deep-learning", "ai", "machine-learning", "neural-networks", "transformers", "diffusion"],
      estimatedMinutes: 680,
      unitCount: 7,
      lessonCount: 21,
      deckCount: 7,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/deep-learning/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/deep-learning/media/cover.webp", import.meta.url),
      "fig-dl-geometry.webp": new URL("../../examples/courses/deep-learning/media/fig-dl-geometry.webp", import.meta.url),
      "fig-dl-optimization.webp": new URL("../../examples/courses/deep-learning/media/fig-dl-optimization.webp", import.meta.url),
      "fig-dl-generalization.webp": new URL("../../examples/courses/deep-learning/media/fig-dl-generalization.webp", import.meta.url),
      "fig-dl-vision.webp": new URL("../../examples/courses/deep-learning/media/fig-dl-vision.webp", import.meta.url),
      "fig-dl-transformers.webp": new URL("../../examples/courses/deep-learning/media/fig-dl-transformers.webp", import.meta.url),
      "fig-dl-generative.webp": new URL("../../examples/courses/deep-learning/media/fig-dl-generative.webp", import.meta.url),
      "fig-dl-rl-theory.webp": new URL("../../examples/courses/deep-learning/media/fig-dl-rl-theory.webp", import.meta.url),
      "dl-relu-folding.mp4": new URL("../../examples/courses/deep-learning/media/dl-relu-folding.mp4", import.meta.url),
      "dl-relu-folding.webp": new URL("../../examples/courses/deep-learning/media/dl-relu-folding.webp", import.meta.url),
      "dl-backprop-flow.mp4": new URL("../../examples/courses/deep-learning/media/dl-backprop-flow.mp4", import.meta.url),
      "dl-backprop-flow.webp": new URL("../../examples/courses/deep-learning/media/dl-backprop-flow.webp", import.meta.url),
      "dl-self-attention-matrix.mp4": new URL("../../examples/courses/deep-learning/media/dl-self-attention-matrix.mp4", import.meta.url),
      "dl-self-attention-matrix.webp": new URL("../../examples/courses/deep-learning/media/dl-self-attention-matrix.webp", import.meta.url),
      "dl-diffusion-denoise.mp4": new URL("../../examples/courses/deep-learning/media/dl-diffusion-denoise.mp4", import.meta.url),
      "dl-diffusion-denoise.webp": new URL("../../examples/courses/deep-learning/media/dl-diffusion-denoise.webp", import.meta.url),
    },
  },
  {
    id: "bc-mortgage-services-2026",
    fallback: {
      id: "bc-mortgage-services-2026",
      name: "BC Mortgage Services Mastery (2026)",
      subtitle: "21-chapter independent exam-prep course for BC Mortgage Services licensing under the October 13, 2026 MSA.",
      description:
        "A comprehensive 21-chapter independent mastery course covering BC law, the October 13, 2026 Mortgage Services Act, FINTRAC AML compliance, BC land title & foreclosure, financial statements, Canadian mortgage mathematics & HP 10bII+, OSFI B-20 underwriting, commercial DSCR/LTV, refinancing/VTB analysis, real estate appraisal, and end-to-end mortgage brokering. Not affiliated with UBC Sauder or BCFSA.",
      subject: "Finance & Real Estate Law",
      level: "Professional · Licensing Prep",
      icon: "⌂",
      accent: "#7db0b3",
      cover: "cover.webp",
      tags: ["mortgage", "british-columbia", "finance", "real-estate", "msa-2026", "exam-prep"],
      estimatedMinutes: 980,
      unitCount: 6,
      lessonCount: 21,
      deckCount: 6,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/bc-mortgage-services/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/bc-mortgage-services/media/cover.webp", import.meta.url),
      "mod1-law.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod1-law.webp", import.meta.url),
      "mod2-property.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod2-property.webp", import.meta.url),
      "mod3-statements.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod3-statements.webp", import.meta.url),
      "mod4-finance.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod4-finance.webp", import.meta.url),
      "mod5-underwriting.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod5-underwriting.webp", import.meta.url),
      "mod6-appraisal.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod6-appraisal.webp", import.meta.url),
      "manim-semi-annual-rate.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-semi-annual-rate.mp4", import.meta.url),
      "manim-amortization-tipping.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-amortization-tipping.mp4", import.meta.url),
      "manim-ltv-dscr-constraint.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-ltv-dscr-constraint.mp4", import.meta.url),
      "manim-vtb-market-value.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-vtb-market-value.mp4", import.meta.url),
    },
  },
];

export const BUNDLED_COURSE_IDS: readonly string[] = REGISTRY.map((r) => r.id);

async function readBundledOptional(url: URL): Promise<Uint8Array | null> {
  if (url.protocol === "file:") {
    const filePath = fileURLToPath(url);
    if (!existsSync(filePath)) return null;
    const buf = readFileSync(filePath);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const r = await fetch(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new EtudeError(`couldn't load bundled course asset (${r.status})`, 502);
  return new Uint8Array(await r.arrayBuffer());
}

function readLocalManifestSync(entry: BundledCourseEntry): CourseV2Manifest | null {
  if (entry.manifestUrl.protocol !== "file:") return null;
  const filePath = fileURLToPath(entry.manifestUrl);
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as CourseV2Manifest;
    return parsed?.etude === "course/2" ? parsed : null;
  } catch {
    return null;
  }
}

/** Lists all bundled showcase courses and whether each is already installed in the collection. */
export function listBundledCourses(installedIds: ReadonlySet<string> = new Set()): BundledCourseSummary[] {
  return REGISTRY.map((entry) => {
    const local = readLocalManifestSync(entry);
    const available = entry.manifestUrl.protocol !== "file:" || local !== null;
    if (!local) {
      return {
        ...entry.fallback,
        installed: installedIds.has(entry.id),
        available,
      };
    }
    const derivedLessons = local.lessons?.length ? local.lessons : deriveCourseV2Lessons(local);
    const estimatedMinutes =
      typeof local.estimatedMinutes === "number"
        ? local.estimatedMinutes
        : derivedLessons.reduce((sum, l) => sum + (l.minutes ?? 0), 0) || entry.fallback.estimatedMinutes;
    return {
      id: local.id || entry.id,
      name: local.name || entry.fallback.name,
      subtitle: local.subtitle ?? entry.fallback.subtitle,
      description: local.description ?? entry.fallback.description,
      subject: local.subject ?? entry.fallback.subject,
      level: local.level ?? entry.fallback.level,
      icon: local.icon ?? entry.fallback.icon,
      accent: local.accent ?? entry.fallback.accent,
      ...(local.cover ? { cover: local.cover } : entry.fallback.cover ? { cover: entry.fallback.cover } : {}),
      tags: local.tags?.length ? local.tags : entry.fallback.tags,
      estimatedMinutes,
      unitCount: local.units?.length ?? entry.fallback.unitCount,
      lessonCount: derivedLessons.length || entry.fallback.lessonCount,
      deckCount: local.decks?.length ?? entry.fallback.deckCount,
      version: local.version || entry.fallback.version,
      installed: installedIds.has(entry.id),
      available: true,
    };
  });
}

/** Loads a bundled showcase course and all available media assets into a CoursePackage. */
export async function loadBundledCourse(id: string): Promise<CoursePackage> {
  const entry = REGISTRY.find((r) => r.id === id);
  if (!entry) throw new EtudeError(`unknown bundled course "${id}"`, 404);

  const rawManifest = await readBundledOptional(entry.manifestUrl);
  if (!rawManifest) {
    throw new EtudeError(`bundled course "${id}" assets are not present in this install`, 404);
  }
  let manifest: CourseV2Manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(rawManifest)) as CourseV2Manifest;
  } catch (e) {
    throw new EtudeError(`bundled course "${id}" manifest is invalid JSON: ${(e as Error).message}`, 500);
  }
  if (manifest?.etude !== "course/2") {
    throw new EtudeError(`bundled course "${id}" must declare etude: "course/2"`, 500);
  }
  if (!manifest.lessons || manifest.lessons.length === 0) {
    manifest = { ...manifest, lessons: deriveCourseV2Lessons(manifest) };
  }

  const media: CourseMediaAsset[] = [];
  for (const [name, url] of Object.entries(entry.media)) {
    const data = await readBundledOptional(url);
    if (!data) continue;
    media.push({ name, mime: courseMediaMime(name), data });
  }

  return {
    manifest,
    html: "",
    ...(media.length ? { media } : {}),
  };
}

/** Installs one bundled showcase course into the collection. */
export async function installBundledCourse(
  e: Etude,
  id: string,
): Promise<{ course: InstalledCourse; status: "installed" | "updated" | "unchanged" }> {
  const pkg = await loadBundledCourse(id);
  return coursesFor(e).install(pkg, { source: "bundled" });
}

/** Installs all available bundled showcase courses into the collection. */
export async function installAllBundledCourses(e: Etude): Promise<InstalledCourse[]> {
  const installed: InstalledCourse[] = [];
  for (const entry of REGISTRY) {
    const res = await installBundledCourse(e, entry.id);
    installed.push(res.course);
  }
  return installed;
}
