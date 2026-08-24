"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type K562Effector = "CBX3" | "Dnmt3a" | "EED" | "KRAB" | "LSD1";
type HistoricalEffector = "LSD1_NIH3T3";
type Effector = K562Effector | HistoricalEffector;
type Metric = "absolute" | "negative" | "positive";
type AnalysisMethod = "quantile";
type ScreenPhase = "establishment" | "maintenance";
type ScreenMode = "k562-panel" | "nih3t3-lsd1" | "lsd1-comparison";
type NodeLimit = 100 | 200 | 500 | "all";
type ShrnaRecord = {
  pool: string;
  poolCategory: "library" | "positive control" | "negative control";
  name: string;
  gene: string;
  guide: string | null;
  guideRaw: string;
  guideStatus: "supplied" | "ambiguous base" | "not supplied";
  score: number;
};
type SgrnaRecord = {
  gene: string;
  id: string;
  pool: string | null;
  position: number | null;
  guide15mer: string | null;
  guide20mer: string | null;
  guideSequenceStatus: "supplied" | "partially supplied" | "not supplied";
  scores: Record<
    K562Effector,
    {
      lfc: number | null;
      pValue: number | null;
    }
  >;
};
type GeneRecord = {
  gene: string;
  scores: Partial<Record<Effector, number>>;
  ranks?: Partial<Record<Effector, number>>;
  sourceRanks?: Partial<Record<Effector, number>>;
  historicalGene?: string;
  screenCategory?: string;
  pValues?: Partial<Record<Effector, number>>;
};
type ScreenData = {
  metadata: {
    effectors: Effector[];
    geneCount: number;
    scoreCount: number;
    hasPValues?: boolean;
    analysisMethod?: string;
    analysisLabel?: string;
    screenPhase?: ScreenPhase;
    sourceWorkbook?: string;
    sourcePaper?: string;
    cellLine?: string;
    organism?: string;
    shrnaCount?: number;
    libraryShrnaCount?: number;
    controlShrnaCount?: number;
    validGuideCount?: number;
    sharedGeneCount?: number;
    summary: Record<
      string,
      { min: number; max: number; mean: number; measured: number }
    >;
  };
  genes: GeneRecord[];
};
type HistoricalData = ScreenData & {
  shrnasByGene: Record<string, ShrnaRecord[]>;
};
type K562GuideData = {
  metadata: {
    sourceWorkbook: string;
    sourceWorkbooks: string[];
    sourceLibraryWorkbook: string;
    sgrnaCount: number;
    geneCount: number;
    guide15merCount: number;
    guide20merCount: number;
    completeGuidePairCount: number;
    effectors: K562Effector[];
  };
  sgrnasByGene: Record<string, SgrnaRecord[]>;
};
type Point = { x: number; y: number };
type GeneNode = GeneRecord & Point;
type UniqueAggregateNode = Point & {
  effector: Effector;
  count: number;
  expanded: boolean;
};
type Edge = {
  gene: string;
  effector: Effector;
  from: Point;
  to: Point;
  score: number;
};
type ExternalTarget = {
  label: string;
  url: string;
};
type NetworkTooltip = {
  key: string;
  title: string;
  detail?: string;
  x: number;
  y: number;
};

const EFFECTOR_COLORS: Record<Effector, string> = {
  CBX3: "#6C7FA7",
  Dnmt3a: "#345C7D",
  EED: "#B388BC",
  KRAB: "#189E74",
  LSD1: "#3A9AB1",
  LSD1_NIH3T3: "#D5A45A",
};
const K562_EFFECTORS: K562Effector[] = [
  "CBX3",
  "Dnmt3a",
  "EED",
  "KRAB",
  "LSD1",
];
const NODE_LIMIT_OPTIONS: NodeLimit[] = [100, 200, 500, "all"];

const METRIC_LABELS: Record<Metric, string> = {
  absolute: "Strongest absolute",
  negative: "Most negative",
  positive: "Most positive",
};

const PAPER_URL = "https://pmc.ncbi.nlm.nih.gov/articles/PMC8096265/";

const SCREEN_MODES: Record<
  ScreenMode,
  { label: string; shortLabel: string; description: string }
> = {
  "k562-panel": {
    label: "K562 five-effector screen",
    shortLabel: "K562 panel",
    description: "The current five-effector silencing screen in K562 cells.",
  },
  "nih3t3-lsd1": {
    label: "Historical LSD1 screen · NIH-3T3",
    shortLabel: "NIH-3T3 LSD1",
    description:
      "Published mouse fibroblast LSD1 RNAi screen with guide-level data.",
  },
  "lsd1-comparison": {
    label: "Compare LSD1 · K562 vs NIH-3T3",
    shortLabel: "LSD1 comparison",
    description:
      "Cross-screen view of genes measured in both LSD1 experiments.",
  },
};

const ANALYSIS_METHODS: Record<
  AnalysisMethod,
  {
    label: string;
    shortLabel: string;
    description: string;
    json: string;
    csv: string;
  }
> = {
  quantile: {
    label: "Quantile-normalized gene LFC",
    shortLabel: "Quantile-normalized",
    description:
      "Calculated across the five replacement gene-level effector screens; network edges never use raw gene LFC.",
    json: "reviewer-data/screen-data-quantile.json",
    csv: "reviewer-data/screen-data-quantile.csv",
  },
};

const SCREEN_PHASES: Record<
  ScreenPhase,
  {
    label: string;
    shortLabel: string;
    description: string;
    geneJson: string;
    geneCsv: string;
    guideJson: string;
    guideCsv: string;
  }
> = {
  establishment: {
    label: "Establishment",
    shortLabel: "5-effector K562 screen",
    description:
      "Dependencies measured while repression is being established by CBX3, DNMT3A, EED, KRAB, or LSD1.",
    geneJson: "reviewer-data/screen-data-quantile.json",
    geneCsv: "reviewer-data/screen-data-quantile.csv",
    guideJson: "reviewer-data/k562-sgrnas.json",
    guideCsv: "reviewer-data/k562-sgrnas.csv",
  },
  maintenance: {
    label: "Maintenance",
    shortLabel: "CBX3 + KRAB K562 screens",
    description:
      "Dependencies measured after CBX3- or KRAB-mediated repression has already been established.",
    geneJson: "reviewer-data/screen-data-maintenance-quantile.json",
    geneCsv: "reviewer-data/screen-data-maintenance-quantile.csv",
    guideJson: "reviewer-data/k562-sgrnas-maintenance.json",
    guideCsv: "reviewer-data/k562-sgrnas-maintenance.csv",
  },
};

const EFFECTOR_POSITIONS: Record<Effector, Point> = {
  CBX3: { x: 450, y: 92 },
  Dnmt3a: { x: 740, y: 224 },
  EED: { x: 645, y: 505 },
  KRAB: { x: 255, y: 505 },
  LSD1: { x: 160, y: 224 },
  LSD1_NIH3T3: { x: 450, y: 92 },
};

function effectorLabel(effector: Effector, screenMode: ScreenMode) {
  if (effector === "LSD1_NIH3T3") return "LSD1 · NIH-3T3";
  if (effector === "LSD1" && screenMode === "lsd1-comparison") {
    return "LSD1 · K562";
  }
  return effector;
}

function effectorNodeLabel(effector: Effector, screenMode: ScreenMode) {
  if (effector === "LSD1_NIH3T3") return "NIH3T3 LSD1";
  if (effector === "LSD1" && screenMode === "lsd1-comparison") {
    return "K562 LSD1";
  }
  return effector;
}

function scoreType(effector: Effector) {
  return effector === "LSD1_NIH3T3" ? "Gene score" : "Quantile LFC";
}

function metricLabel(metric: Metric, screenMode: ScreenMode) {
  return `${METRIC_LABELS[metric]} ${
    screenMode === "k562-panel" ? "quantile LFC" : "score"
  }`;
}

function isK562Effector(effector: Effector): effector is K562Effector {
  return effector !== "LSD1_NIH3T3";
}

function buildLsd1Comparison(
  k562Data: ScreenData,
  historicalData: HistoricalData,
): ScreenData {
  const genesByKey = new Map<string, GeneRecord>();
  for (const k562Gene of k562Data.genes) {
    genesByKey.set(k562Gene.gene.toUpperCase(), {
      gene: k562Gene.gene,
      scores: { LSD1: k562Gene.scores.LSD1 },
      pValues: { LSD1: k562Gene.pValues?.LSD1 },
    });
  }
  let sharedGeneCount = 0;
  for (const historicalGene of historicalData.genes) {
    const key = historicalGene.gene.toUpperCase();
    const existing = genesByKey.get(key);
    if (existing) sharedGeneCount += 1;
    genesByKey.set(key, {
      gene: existing?.gene ?? historicalGene.gene,
      historicalGene: historicalGene.gene,
      screenCategory: historicalGene.screenCategory,
      scores: {
        ...existing?.scores,
        LSD1_NIH3T3: historicalGene.scores.LSD1_NIH3T3,
      },
      pValues: existing?.pValues,
    });
  }
  const genes = [...genesByKey.values()].sort((a, b) =>
    a.gene.localeCompare(b.gene),
  );
  return {
    metadata: {
      effectors: ["LSD1", "LSD1_NIH3T3"],
      geneCount: genes.length,
      scoreCount:
        k562Data.metadata.summary.LSD1.measured +
        historicalData.metadata.summary.LSD1_NIH3T3.measured,
      sharedGeneCount,
      hasPValues: true,
      analysisMethod: "cross-screen",
      analysisLabel: "K562 versus NIH-3T3 LSD1",
      sourcePaper: PAPER_URL,
      summary: {
        LSD1: k562Data.metadata.summary.LSD1,
        LSD1_NIH3T3: historicalData.metadata.summary.LSD1_NIH3T3,
      },
    },
    genes,
  };
}

function getEffectorPositions(effectors: Effector[]) {
  if (effectors.length === 1) {
    return { [effectors[0]]: { x: 450, y: 110 } } as Partial<
      Record<Effector, Point>
    >;
  }
  if (effectors.length === 2) {
    return {
      [effectors[0]]: { x: 275, y: 300 },
      [effectors[1]]: { x: 625, y: 300 },
    } as Partial<Record<Effector, Point>>;
  }
  if (effectors.length === 3) {
    return {
      [effectors[0]]: { x: 450, y: 105 },
      [effectors[1]]: { x: 650, y: 440 },
      [effectors[2]]: { x: 250, y: 440 },
    } as Partial<Record<Effector, Point>>;
  }
  return EFFECTOR_POSITIONS;
}

function sortGenes(genes: GeneRecord[], effector: Effector, metric: Metric) {
  return [...genes].sort((a, b) => {
    const aScore = a.scores[effector]!;
    const bScore = b.scores[effector]!;
    if (metric === "negative") return aScore - bScore;
    if (metric === "positive") return bScore - aScore;
    return Math.abs(bScore) - Math.abs(aScore);
  });
}

function bestEffectorForGene(
  gene: GeneRecord,
  effectors: Effector[],
  metric: Metric,
) {
  const measuredEffectors = effectors.filter(
    (effector) => gene.scores[effector] !== undefined,
  );
  return measuredEffectors.reduce((best, current) => {
    if (metric === "negative") {
      return gene.scores[current]! < gene.scores[best]! ? current : best;
    }
    if (metric === "positive") {
      return gene.scores[current]! > gene.scores[best]! ? current : best;
    }
    return Math.abs(gene.scores[current]!) > Math.abs(gene.scores[best]!)
      ? current
      : best;
  });
}

function formatScore(value: number) {
  return `${value > 0 ? "+" : ""}${value.toFixed(3)}`;
}

function scoreColor(value: number) {
  return value < 0 ? "#75bfff" : "#ff8a72";
}

function bestSgrnaEffector(
  sgrna: SgrnaRecord,
  effectors: K562Effector[],
  metric: Metric,
) {
  const measured = effectors.filter(
    (effector) => sgrna.scores[effector].lfc !== null,
  );
  const candidates = measured.length ? measured : (["LSD1"] as K562Effector[]);
  return candidates.reduce((best, current) => {
    const currentScore = sgrna.scores[current].lfc ?? 0;
    const bestScore = sgrna.scores[best].lfc ?? 0;
    if (metric === "negative") return currentScore < bestScore ? current : best;
    if (metric === "positive") return currentScore > bestScore ? current : best;
    return Math.abs(currentScore) > Math.abs(bestScore) ? current : best;
  });
}

function keyActivate(event: React.KeyboardEvent, action: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action();
  }
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function stringHash(value: string) {
  return [...value].reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0,
    2166136261,
  );
}

export default function Home() {
  const [k562Data, setK562Data] = useState<ScreenData | null>(null);
  const [historicalData, setHistoricalData] =
    useState<HistoricalData | null>(null);
  const [k562GuideData, setK562GuideData] =
    useState<K562GuideData | null>(null);
  const [screenPhase, setScreenPhase] =
    useState<ScreenPhase>("establishment");
  const [screenMode, setScreenMode] = useState<ScreenMode>("k562-panel");
  const analysisMethod: AnalysisMethod = "quantile";
  const [selectedEffectors, setSelectedEffectors] = useState<Effector[]>([]);
  const [selectedGene, setSelectedGene] = useState<GeneRecord | null>(null);
  const [metric, setMetric] = useState<Metric>("absolute");
  const [lfcCutoff, setLfcCutoff] = useState(0.25);
  const [nodeLimit, setNodeLimit] = useState<NodeLimit>(500);
  const [networkZoom, setNetworkZoom] = useState(1);
  const [accessCount, setAccessCount] = useState<number | null>(null);
  const [sharedOnly, setSharedOnly] = useState(false);
  const [expandedUniqueEffector, setExpandedUniqueEffector] =
    useState<Effector | null>(null);
  const [query, setQuery] = useState("");
  const [externalTarget, setExternalTarget] =
    useState<ExternalTarget | null>(null);
  const [copiedExternal, setCopiedExternal] = useState(false);
  const [networkTooltip, setNetworkTooltip] =
    useState<NetworkTooltip | null>(null);
  const [highlightedGene, setHighlightedGene] = useState<string | null>(null);
  const [expandedGuide, setExpandedGuide] = useState<string | null>(null);
  const [copiedGuide, setCopiedGuide] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(SCREEN_PHASES[screenPhase].geneJson)
      .then((response) => response.json())
      .then((nextData) => {
        if (!cancelled) setK562Data(nextData);
      });
    return () => {
      cancelled = true;
    };
  }, [analysisMethod, screenPhase]);

  useEffect(() => {
    let cancelled = false;
    fetch("reviewer-data/nih3t3-lsd1.json")
      .then((response) => response.json())
      .then((nextData) => {
        if (!cancelled) setHistoricalData(nextData);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(SCREEN_PHASES[screenPhase].guideJson)
      .then((response) => response.json())
      .then((nextData) => {
        if (!cancelled) setK562GuideData(nextData);
      });
    return () => {
      cancelled = true;
    };
  }, [screenPhase]);

  useEffect(() => {
    let cancelled = false;
    fetch("reviewer-access-count", { method: "POST" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!cancelled && typeof result?.count === "number") {
          setAccessCount(result.count);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const data = useMemo(() => {
    if (screenMode === "k562-panel") return k562Data;
    if (screenMode === "nih3t3-lsd1") return historicalData;
    if (!k562Data || !historicalData) return null;
    return buildLsd1Comparison(k562Data, historicalData);
  }, [screenMode, k562Data, historicalData]);

  const geneMap = useMemo(
    () => new Map(data?.genes.map((gene) => [gene.gene.toUpperCase(), gene])),
    [data],
  );

  const activeEffectors = useMemo(
    () =>
      data
        ? selectedEffectors.length
          ? data.metadata.effectors.filter((effector) =>
              selectedEffectors.includes(effector),
            )
          : data.metadata.effectors
        : [],
    [data, selectedEffectors],
  );
  const selectedEffector =
    activeEffectors.length === 1 ? activeEffectors[0] : null;

  const maxAbsoluteScore = useMemo(() => {
    if (!data) return 1;
    return Math.ceil(
      Math.max(
        ...data.metadata.effectors.flatMap((effector) => [
          Math.abs(data.metadata.summary[effector].min),
          Math.abs(data.metadata.summary[effector].max),
        ]),
      ) * 10,
    ) / 10;
  }, [data]);

  const passesPairFilters = useCallback(
    (gene: GeneRecord, effector: Effector) => {
      const score = gene.scores[effector];
      return score !== undefined && Math.abs(score) >= lfcCutoff;
    },
    [lfcCutoff],
  );

  const qualifyingEffectorCount = useCallback(
    (gene: GeneRecord) =>
      activeEffectors.filter((effector) => passesPairFilters(gene, effector))
        .length,
    [activeEffectors, passesPairFilters],
  );

  const filteredGenes = useMemo(() => {
    if (!data) return [];
    return data.genes.filter((gene) => {
      if (selectedEffector && !passesPairFilters(gene, selectedEffector)) {
        return false;
      }
      const count = qualifyingEffectorCount(gene);
      return sharedOnly ? count >= 2 : count >= 1;
    });
  }, [
    data,
    selectedEffector,
    qualifyingEffectorCount,
    passesPairFilters,
    sharedOnly,
  ]);

  const passingPairCount = useMemo(
    () =>
      data?.genes.reduce(
        (total, gene) => total + qualifyingEffectorCount(gene),
        0,
      ) ?? 0,
    [data, qualifyingEffectorCount],
  );

  const sharedGeneCount = useMemo(
    () =>
      data?.genes.filter((gene) => qualifyingEffectorCount(gene) >= 2)
        .length ?? 0,
    [data, qualifyingEffectorCount],
  );

  const displayNodeLimit = nodeLimit === "all" ? Number.POSITIVE_INFINITY : nodeLimit;

  const topHits = useMemo(() => {
    if (!data) return [];
    if (selectedEffector) {
      return sortGenes(filteredGenes, selectedEffector, metric);
    }
    return [...filteredGenes].sort((a, b) => {
      const aEffector = bestEffectorForGene(a, activeEffectors, metric);
      const bEffector = bestEffectorForGene(b, activeEffectors, metric);
      if (metric === "negative") {
        return a.scores[aEffector]! - b.scores[bEffector]!;
      }
      if (metric === "positive") {
        return b.scores[bEffector]! - a.scores[aEffector]!;
      }
      return (
        Math.abs(b.scores[bEffector]!) - Math.abs(a.scores[aEffector]!)
      );
    });
  }, [data, selectedEffector, activeEffectors, metric, filteredGenes]);

  const network = useMemo(() => {
    if (!data) {
      return {
        genes: [] as GeneNode[],
        effectors: [] as Array<{ effector: Effector } & Point>,
        edges: [] as Edge[],
        aggregateNodes: [] as UniqueAggregateNode[],
        sharedCount: 0,
        uniqueCount: 0,
        expandedUniqueCount: 0,
      };
    }

    const activePositions = getEffectorPositions(activeEffectors);
    const effectors = activeEffectors.map((effector) => ({
      effector,
      ...activePositions[effector]!,
    }));

    if (selectedGene) {
      const center = { x: 450, y: 310 };
      return {
        genes: [{ ...selectedGene, ...center }],
        effectors,
        edges: activeEffectors.map((effector) => ({
          gene: selectedGene.gene,
          effector,
          from: center,
          to: activePositions[effector]!,
          score: selectedGene.scores[effector]!,
        })).filter((edge) => selectedGene.scores[edge.effector] !== undefined),
        aggregateNodes: [] as UniqueAggregateNode[],
        sharedCount: 0,
        uniqueCount: 0,
        expandedUniqueCount: 0,
      };
    }

    if (selectedEffector) {
      const center = { x: 450, y: 300 };
      const hits = sortGenes(filteredGenes, selectedEffector, metric).slice(
        0,
        displayNodeLimit,
      );
      const genes = hits.map((gene, index) => {
        const angle = index * 2.399963 - Math.PI / 2;
        const radius = 84 + Math.sqrt(index) * 21;
        return {
          ...gene,
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
        };
      });
      return {
        genes,
        effectors: [{ effector: selectedEffector, ...center }],
        edges: genes.map((gene) => ({
          gene: gene.gene,
          effector: selectedEffector,
          from: { x: gene.x, y: gene.y },
          to: center,
          score: gene.scores[selectedEffector]!,
        })),
        aggregateNodes: [] as UniqueAggregateNode[],
        sharedCount: 0,
        uniqueCount: 0,
        expandedUniqueCount: 0,
      };
    }

    const linkedGenes = filteredGenes.map((gene) => ({
      gene,
      linkedEffectors: activeEffectors.filter((effector) =>
        passesPairFilters(gene, effector),
      ),
    }));
    const sharedGenes = linkedGenes.filter(
      (entry) => entry.linkedEffectors.length >= 2,
    );
    const sharedGeneNames = new Set(
      sharedGenes.map((entry) => entry.gene.gene),
    );
    const orderedSharedGenes = topHits
      .filter((gene) => sharedGeneNames.has(gene.gene))
      .slice(0, displayNodeLimit)
      .map(
        (gene) =>
          sharedGenes.find((entry) => entry.gene.gene === gene.gene)!,
      );
    const uniqueByEffector = new Map<Effector, GeneRecord[]>(
      activeEffectors.map((effector) => [effector, []]),
    );
    for (const entry of linkedGenes) {
      if (entry.linkedEffectors.length === 1) {
        uniqueByEffector.get(entry.linkedEffectors[0])!.push(entry.gene);
      }
    }

    const genes: GeneNode[] = [];
    const edges: Edge[] = [];
    const groupIndexes = new Map<string, number>();
    for (const entry of orderedSharedGenes) {
      const groupKey = entry.linkedEffectors.join("|");
      const groupIndex = groupIndexes.get(groupKey) ?? 0;
      groupIndexes.set(groupKey, groupIndex + 1);
      const base = entry.linkedEffectors.reduce(
        (point, effector) => ({
          x: point.x + activePositions[effector]!.x,
          y: point.y + activePositions[effector]!.y,
        }),
        { x: 0, y: 0 },
      );
      base.x /= entry.linkedEffectors.length;
      base.y /= entry.linkedEffectors.length;
      const angle =
        groupIndex * 2.399963 +
        ((stringHash(entry.gene.gene) % 360) * Math.PI) / 180;
      const radius = 20 + Math.sqrt(groupIndex) * 14;
      const point = {
        x: clamp(base.x + Math.cos(angle) * radius, 58, 842),
        y: clamp(base.y + Math.sin(angle) * radius, 58, 542),
      };
      genes.push({ ...entry.gene, ...point });
      for (const effector of entry.linkedEffectors) {
        edges.push({
          gene: entry.gene.gene,
          effector,
          from: point,
          to: activePositions[effector]!,
          score: entry.gene.scores[effector]!,
        });
      }
    }

    const aggregateNodes: UniqueAggregateNode[] = [];
    let uniqueCount = 0;
    let expandedUniqueCount = 0;
    if (!sharedOnly) {
      for (const effector of activeEffectors) {
        const uniqueGenes = sortGenes(
          uniqueByEffector.get(effector) ?? [],
          effector,
          metric,
        );
        uniqueCount += uniqueGenes.length;
        if (!uniqueGenes.length) continue;
        const effectorPoint = activePositions[effector]!;
        const awayFromCenter = {
          x: effectorPoint.x - 450,
          y: effectorPoint.y - 300,
        };
        const distance =
          Math.hypot(awayFromCenter.x, awayFromCenter.y) || 1;
        const radialCandidate = {
          x: clamp(
            effectorPoint.x + (awayFromCenter.x / distance) * 144,
            42,
            858,
          ),
          y: clamp(
            effectorPoint.y + (awayFromCenter.y / distance) * 144,
            42,
            558,
          ),
        };
        const clippedDistance = Math.hypot(
          radialCandidate.x - effectorPoint.x,
          radialCandidate.y - effectorPoint.y,
        );
        const aggregatePoint =
          clippedDistance < 110
            ? {
                x: clamp(
                  radialCandidate.x +
                    (-awayFromCenter.y / distance) * 120,
                  42,
                  858,
                ),
                y: clamp(
                  radialCandidate.y +
                    (awayFromCenter.x / distance) * 120,
                  42,
                  558,
                ),
              }
            : radialCandidate;
        const expanded = expandedUniqueEffector === effector;
        aggregateNodes.push({
          effector,
          count: uniqueGenes.length,
          expanded,
          ...aggregatePoint,
        });
        if (!expanded) continue;
        const visibleUniqueGenes = uniqueGenes.slice(0, displayNodeLimit);
        expandedUniqueCount = visibleUniqueGenes.length;
        visibleUniqueGenes.forEach((gene, index) => {
          const angle =
            index * 2.399963 +
            activeEffectors.indexOf(effector) * 0.61;
          const radius = 46 + Math.sqrt(index) * 15;
          const point = {
            x: clamp(
              aggregatePoint.x + Math.cos(angle) * radius,
              48,
              852,
            ),
            y: clamp(
              aggregatePoint.y + Math.sin(angle) * radius,
              48,
              552,
            ),
          };
          genes.push({ ...gene, ...point });
          edges.push({
            gene: gene.gene,
            effector,
            from: point,
            to: effectorPoint,
            score: gene.scores[effector]!,
          });
        });
      }
    }

    return {
      genes,
      effectors,
      edges,
      aggregateNodes,
      sharedCount: sharedGenes.length,
      uniqueCount,
      expandedUniqueCount,
    };
  }, [
    data,
    selectedEffector,
    activeEffectors,
    selectedGene,
    metric,
    filteredGenes,
    displayNodeLimit,
    sharedOnly,
    topHits,
    expandedUniqueEffector,
    passesPairFilters,
  ]);

  const relativeScoreStrength = (effector: Effector, score: number) => {
    const summary = data?.metadata.summary[effector];
    if (!summary) return 0;
    const scale = Math.max(Math.abs(summary.min), Math.abs(summary.max), 0.01);
    return Math.min(1, Math.abs(score) / scale);
  };
  const visibleTopHits = useMemo(() => {
    const visibleGeneNames = new Set(
      network.genes.map((gene) => gene.gene.toUpperCase()),
    );
    return topHits.filter((gene) =>
      visibleGeneNames.has(gene.gene.toUpperCase()),
    );
  }, [network.genes, topHits]);
  const networkTooltipWidth = networkTooltip
    ? Math.min(
        230,
        Math.max(
          86,
          28 +
            Math.max(
              networkTooltip.title.length,
              networkTooltip.detail?.length ?? 0,
            ) *
              6.6,
        ),
      )
    : 0;

  function focusEffector(effector: Effector) {
    setSelectedEffectors([effector]);
    setSharedOnly(false);
    setExpandedUniqueEffector(null);
    setSelectedGene(null);
    setQuery("");
    setHighlightedGene(null);
  }

  function toggleEffector(effector: Effector) {
    if (!selectedEffectors.length) setSharedOnly(false);
    setExpandedUniqueEffector(null);
    setSelectedEffectors((current) => {
      if (!current.length) return [effector];
      if (current.includes(effector)) {
        const next = current.filter((item) => item !== effector);
        if (next.length === 1) setSharedOnly(false);
        return next;
      }
      if (current.length >= 3) return current;
      return [...current, effector];
    });
    setNetworkTooltip(null);
    setHighlightedGene(null);
  }

  function showAllEffectors() {
    setSelectedEffectors([]);
    setExpandedUniqueEffector(null);
    setNetworkTooltip(null);
    setHighlightedGene(null);
  }

  function resetExplorer() {
    setScreenMode("k562-panel");
    setSelectedEffectors([]);
    setSelectedGene(null);
    setMetric("absolute");
    setLfcCutoff(0.25);
    setNodeLimit(500);
    setNetworkZoom(1);
    setSharedOnly(false);
    setExpandedUniqueEffector(null);
    setQuery("");
    setExternalTarget(null);
    setCopiedExternal(false);
    setNetworkTooltip(null);
    setHighlightedGene(null);
    setExpandedGuide(null);
    setCopiedGuide(null);
  }

  function goBackOneLevel() {
    if (selectedGene) {
      setSelectedGene(null);
      setQuery("");
      setExpandedGuide(null);
      setCopiedGuide(null);
    } else if (expandedUniqueEffector) {
      setExpandedUniqueEffector(null);
    } else if (selectedEffectors.length) {
      showAllEffectors();
    } else if (screenMode !== "k562-panel") {
      chooseScreenMode("k562-panel");
    }
    setNetworkTooltip(null);
    setHighlightedGene(null);
  }

  function chooseScreenMode(mode: ScreenMode) {
    setScreenMode(mode);
    setSelectedEffectors([]);
    setSelectedGene(null);
    setQuery("");
    setSharedOnly(false);
    setExpandedUniqueEffector(null);
    setExpandedGuide(null);
    setCopiedGuide(null);
    setNetworkTooltip(null);
    setHighlightedGene(null);
    setLfcCutoff(mode === "k562-panel" ? 0.25 : 0);
    setNetworkZoom(1);
    setMetric("absolute");
  }

  function chooseScreenPhase(phase: ScreenPhase) {
    if (phase === screenPhase) return;
    setK562Data(null);
    setK562GuideData(null);
    setScreenPhase(phase);
    setScreenMode("k562-panel");
    setSelectedEffectors([]);
    setSelectedGene(null);
    setQuery("");
    setSharedOnly(false);
    setExpandedUniqueEffector(null);
    setExpandedGuide(null);
    setCopiedGuide(null);
    setNetworkTooltip(null);
    setHighlightedGene(null);
    setLfcCutoff(0.25);
    setNetworkZoom(1);
    setMetric("absolute");
  }

  function chooseGene(gene: GeneRecord) {
    setSelectedGene(gene);
    setExpandedUniqueEffector(null);
    setQuery(gene.gene);
    setExpandedGuide(null);
    setCopiedGuide(null);
    setHighlightedGene(null);
  }

  function submitSearch() {
    const gene = geneMap.get(query.trim().toUpperCase());
    if (gene) chooseGene(gene);
  }

  function prepareDepMapGene(gene: string) {
    setCopiedExternal(false);
    setExternalTarget({
      label: `${gene} in DepMap`,
      url: `https://depmap.org/portal/gene/${encodeURIComponent(gene)}`,
    });
  }

  function prepareK562Context() {
    setCopiedExternal(false);
    setExternalTarget({
      label: "the K562 DepMap context",
      url: "https://depmap.org/portal/context_explorer/?context=CMLBCRABL1",
    });
  }

  async function copyExternalUrl() {
    if (!externalTarget) return;
    await navigator.clipboard.writeText(externalTarget.url);
    setCopiedExternal(true);
  }

  async function copyGuideValue(value: string | null, key: string) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopiedGuide(key);
  }

  if (!data) {
    return (
      <main className="loading-shell">
        <div className="loading-orbit" />
        <p>
          Loading{" "}
          {screenPhase === "maintenance"
            ? SCREEN_PHASES.maintenance.shortLabel
            : SCREEN_MODES[screenMode].shortLabel}{" "}
          data…
        </p>
      </main>
    );
  }

  const currentScreen =
    screenPhase === "maintenance"
      ? {
          label: "K562 maintenance screens",
          shortLabel: "K562 maintenance",
          description: SCREEN_PHASES.maintenance.description,
        }
      : SCREEN_MODES[screenMode];
  const currentMethod =
    screenPhase === "maintenance"
      ? {
          ...ANALYSIS_METHODS[analysisMethod],
          label: "Quantile-normalized maintenance gene LFC",
          shortLabel: "Maintenance quantile-normalized",
          description:
            "Calculated across the CBX3 and KRAB maintenance screens; network edges never use raw gene LFC.",
          json: SCREEN_PHASES.maintenance.geneJson,
          csv: SCREEN_PHASES.maintenance.geneCsv,
        }
      : ANALYSIS_METHODS[analysisMethod];
  const historicalGeneKey = (
    selectedGene?.historicalGene ??
    selectedGene?.gene ??
    ""
  ).toUpperCase();
  const selectedShrnas =
    screenMode === "k562-panel"
      ? []
      : historicalData?.shrnasByGene[historicalGeneKey] ?? [];
  const k562GeneKey = (selectedGene?.gene ?? "").toUpperCase();
  const selectedSgrnas =
    screenMode === "nih3t3-lsd1"
      ? []
      : k562GuideData?.sgrnasByGene[k562GeneKey] ?? [];
  const guideEffectors = k562GuideData?.metadata.effectors ?? K562_EFFECTORS;
  const activeK562Effectors = activeEffectors.filter(isK562Effector);
  const sortedSelectedSgrnas = [...selectedSgrnas].sort((a, b) => {
    const aEffector =
      selectedEffector && isK562Effector(selectedEffector)
        ? selectedEffector
        : bestSgrnaEffector(a, activeK562Effectors, metric);
    const bEffector =
      selectedEffector && isK562Effector(selectedEffector)
        ? selectedEffector
        : bestSgrnaEffector(b, activeK562Effectors, metric);
    const aScore = a.scores[aEffector].lfc ?? 0;
    const bScore = b.scores[bEffector].lfc ?? 0;
    if (metric === "negative") return aScore - bScore;
    if (metric === "positive") return bScore - aScore;
    return Math.abs(bScore) - Math.abs(aScore);
  });
  const cutoffLabel =
    screenMode === "k562-panel"
      ? "Minimum |quantile LFC|"
      : screenMode === "nih3t3-lsd1"
        ? "Minimum |gene score|"
        : "Minimum |raw score|";
  const screenBadge =
    screenMode === "k562-panel"
      ? `${SCREEN_PHASES[screenPhase].label} · ${currentMethod.label}`
      : screenMode === "nih3t3-lsd1"
        ? "Published NIH-3T3 RNAi screen"
        : `${currentMethod.shortLabel} · K562 vs NIH-3T3`;
  const canGoBack =
    Boolean(selectedGene) ||
    Boolean(expandedUniqueEffector) ||
    selectedEffectors.length > 0 ||
    screenMode !== "k562-panel";
  const backLabel = selectedGene
    ? "Back to network"
    : expandedUniqueEffector
      ? "Collapse unique hits"
      : selectedEffectors.length
        ? "Back to all targets"
        : "Back to K562 overview";

  return (
    <main>
      <header className="site-header">
        <a className="brand" href="#" onClick={resetExplorer}>
          <span className="brand-mark">CA</span>
          <span>
            <strong>Coregulator Atlas</strong>
            <small>Transcriptional effector dependency screen</small>
          </span>
        </a>
        <nav aria-label="Data downloads">
          {screenMode !== "nih3t3-lsd1" && (
            <>
              <a href={currentMethod.csv} download>
                {SCREEN_PHASES[screenPhase].label} genes
              </a>
              <a href={SCREEN_PHASES[screenPhase].guideCsv} download>
                {SCREEN_PHASES[screenPhase].label} sgRNAs
              </a>
            </>
          )}
          {screenMode !== "k562-panel" && (
            <>
              <a href="reviewer-data/nih3t3-lsd1-genes.csv" download>
                NIH genes
              </a>
              <a href="reviewer-data/nih3t3-lsd1-shrnas.csv" download>
                shRNAs
              </a>
            </>
          )}
          <a href="#about">About data</a>
          <a href="#impressum">Impressum</a>
          <form action="reviewer-logout" method="post">
            <button
              type="submit"
              className="lock-reviewer-button"
              onClick={(event) => {
                if (
                  typeof window !== "undefined" &&
                  window.location.hostname.endsWith("github.io")
                ) {
                  event.preventDefault();
                  window.sessionStorage.removeItem(
                    "coregulator-atlas-reviewer-access",
                  );
                  window.location.reload();
                }
              }}
            >
              Lock
            </button>
          </form>
        </nav>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">Functional genomics · interactive explorer</p>
          <h1>
            Map the circuitry
            <br />
            behind <em>gene control.</em>
          </h1>
        </div>
        <div className="hero-copy">
          <p>
            Explore coregulator dependencies across five transcriptional
            effectors in our CRISPR-based K562 establishment screen, then
            switch to dedicated CBX3 and KRAB maintenance networks. As an
            additional reference, compare the K562 LSD1 results with a
            published RNAi screen in mouse NIH-3T3 fibroblasts.
          </p>
          <div
            className="cross-screen-callout"
            aria-label="Two LSD1 screens in different cell lines"
          >
            <span>Additional LSD1 comparison</span>
            <div>
              <strong>Human K562</strong>
              <small>CRISPR</small>
            </div>
            <i>↔</i>
            <div>
              <strong>Mouse NIH-3T3</strong>
              <small>RNAi</small>
            </div>
          </div>
          <div className="stats" aria-label="Dataset summary">
            <span>
              <strong>{data.metadata.effectors.length}</strong>{" "}
              {screenMode === "k562-panel" ? "effectors" : "screen targets"}
            </span>
            <span>
              <strong>{data.metadata.geneCount.toLocaleString()}</strong> genes
            </span>
            <span>
              <strong>{data.metadata.scoreCount.toLocaleString()}</strong>{" "}
              scores
            </span>
          </div>
        </div>
      </section>

      <section className="workspace" aria-label="Dependency network explorer">
        <aside className="controls-panel">
          <div className="panel-heading">
            <span>01</span>
            <h2>Screen view</h2>
          </div>
          <div className="phase-switch" aria-label="Screen phase">
            {(Object.keys(SCREEN_PHASES) as ScreenPhase[]).map((phase) => (
              <button
                key={phase}
                type="button"
                className={screenPhase === phase ? "active" : ""}
                onClick={() => chooseScreenPhase(phase)}
                aria-pressed={screenPhase === phase}
              >
                <strong>{SCREEN_PHASES[phase].label}</strong>
                <small>{SCREEN_PHASES[phase].shortLabel}</small>
              </button>
            ))}
          </div>
          <p className="phase-description">
            {SCREEN_PHASES[screenPhase].description}
          </p>
          <div className="control-block method-control">
            <label htmlFor="screen-mode">Experiment</label>
            {screenPhase === "establishment" ? (
              <select
                id="screen-mode"
                value={screenMode}
                onChange={(event) =>
                  chooseScreenMode(event.target.value as ScreenMode)
                }
              >
                {Object.entries(SCREEN_MODES).map(([value, mode]) => (
                  <option key={value} value={value}>
                    {mode.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="fixed-screen-value" id="screen-mode">
                CBX3 + KRAB maintenance · K562
              </div>
            )}
            <small>{currentScreen.description}</small>
          </div>
          <div className="control-block screen-method-control">
            <label htmlFor="analysis-method">Score processing</label>
            <select
              id="analysis-method"
              value={screenMode === "nih3t3-lsd1" ? "historical" : "quantile"}
              disabled
              aria-label="Score processing method"
            >
              {screenMode === "nih3t3-lsd1" ? (
                <option value="historical">Published gene score</option>
              ) : (
                <option value="quantile">{currentMethod.label}</option>
              )}
            </select>
            <small>
              {screenMode === "nih3t3-lsd1"
                ? "The historical view uses the published gene score."
                : currentMethod.description}
            </small>
          </div>

          <div className="filter-divider effector-divider">
            <span>02</span>
            <strong>Choose up to 3 screen targets</strong>
          </div>
          <small className="effector-selection-help">
            {selectedEffectors.length
              ? `${selectedEffectors.length} selected · click again to remove`
              : `All ${data.metadata.effectors.length} shown · click one to focus`}
          </small>
          <button
            className={`effector-button overview-button ${selectedEffectors.length === 0 ? "active" : ""}`}
            onClick={showAllEffectors}
          >
            <span className="effector-dot overview-dot" />
            <span>
              <strong>All screen targets</strong>
              <small>Network overview</small>
            </span>
            <b>{data.metadata.effectors.length}</b>
          </button>
          {data.metadata.effectors.map((effector) => (
            <button
              className={`effector-button ${selectedEffectors.includes(effector) ? "active" : ""}`}
              key={effector}
              onClick={() => toggleEffector(effector)}
              disabled={
                selectedEffectors.length >= 3 &&
                !selectedEffectors.includes(effector)
              }
              aria-pressed={selectedEffectors.includes(effector)}
              style={{ "--effector-color": EFFECTOR_COLORS[effector] } as React.CSSProperties}
            >
              <span className="effector-dot" />
              <span>
                <strong>{effectorLabel(effector, screenMode)}</strong>
                <small>
                  {data.metadata.summary[effector].min.toFixed(2)} to{" "}
                  {data.metadata.summary[effector].max.toFixed(2)}{" "}
                  {scoreType(effector)}
                </small>
              </span>
              <b>{selectedEffectors.includes(effector) ? "✓" : "+"}</b>
            </button>
          ))}

          <div className="control-block">
            <label htmlFor="metric">Order network by</label>
            <select
              id="metric"
              value={metric}
              onChange={(event) => setMetric(event.target.value as Metric)}
            >
              {Object.keys(METRIC_LABELS).map((value) => (
                <option key={value} value={value}>
                  {metricLabel(value as Metric, screenMode)}
                </option>
              ))}
            </select>
            <small className="control-help">
              Sets which genes enter the Top N view and the order of the gene
              table: strongest absolute, most negative, or most positive LFC.
              This is not biological clustering; node positions may shift when
              the displayed ranked genes change.
            </small>
          </div>

          <div className="control-block">
            <label htmlFor="node-limit">Genes displayed</label>
            <select
              id="node-limit"
              value={nodeLimit}
              onChange={(event) =>
                setNodeLimit(
                  event.target.value === "all"
                    ? "all"
                    : (Number(event.target.value) as NodeLimit),
                )
              }
            >
              {NODE_LIMIT_OPTIONS.map((limit) => (
                <option key={limit} value={limit}>
                  {limit === "all" ? "All screened genes" : `Top ${limit}`}
                </option>
              ))}
            </select>
            <small className="control-help">
              Ranked by the selected score order after the LFC filter.
            </small>
          </div>

          <div className="filter-divider">
            <span>03</span>
            <strong>Filter network</strong>
          </div>

          <div className="control-block">
            <label htmlFor="lfc-cutoff">
              {cutoffLabel} <span>{lfcCutoff.toFixed(2)}</span>
            </label>
            <input
              id="lfc-cutoff"
              type="range"
              min="0"
              max={maxAbsoluteScore}
              step="0.05"
              value={lfcCutoff}
              onChange={(event) => setLfcCutoff(Number(event.target.value))}
            />
          </div>

          <label
            className={`checkbox-control ${activeEffectors.length < 2 ? "disabled" : ""}`}
          >
            <input
              type="checkbox"
              checked={sharedOnly}
              disabled={activeEffectors.length < 2}
              onChange={(event) => {
                setSharedOnly(event.target.checked);
                if (event.target.checked) setExpandedUniqueEffector(null);
              }}
            />
            <span>
              <strong>Shared dependencies only</strong>
              <small>Passes filters for ≥2 selected screen targets</small>
            </span>
          </label>

          <div className="filter-readout">
            <span>
              <strong>{filteredGenes.length.toLocaleString()}</strong>
              eligible genes
            </span>
            <span>
              <strong>{sharedGeneCount.toLocaleString()}</strong>
              shared genes
            </span>
            <span>
              <strong>{passingPairCount.toLocaleString()}</strong>
              passing pairs
            </span>
          </div>
        </aside>

        <section className="network-panel">
          <div className="network-toolbar">
            <div>
              <span className="method-badge">{screenBadge}</span>
              <span className="mode-label">
                {selectedGene
                  ? "Gene focus"
                  : selectedEffector
                    ? `${effectorLabel(selectedEffector, screenMode)} dependencies`
                    : activeEffectors.length === data.metadata.effectors.length
                      ? screenMode === "lsd1-comparison"
                        ? "Cross-screen overview"
                        : `${currentScreen.shortLabel} overview`
                      : `${activeEffectors.length}-target comparison`}
              </span>
              <h2>
                {selectedGene?.gene ??
                  (selectedEffector
                    ? effectorLabel(selectedEffector, screenMode)
                    : null) ??
                  (activeEffectors.length === data.metadata.effectors.length
                    ? "Dependency network"
                    : activeEffectors
                        .map((effector) =>
                          effectorLabel(effector, screenMode),
                        )
                        .join(" + "))}
              </h2>
              {!selectedGene && (
                <p className="network-subtitle">
                  {selectedEffector ? (
                    <>
                      {network.genes.length.toLocaleString()} nodes rendered
                      from {filteredGenes.length.toLocaleString()} eligible
                      genes
                    </>
                  ) : (
                    <>
                      {network.genes.length.toLocaleString()} of{" "}
                      {network.sharedCount.toLocaleString()} shared genes shown
                      {" · "}
                      {network.aggregateNodes.length.toLocaleString()} unique-hit
                      groups ({network.uniqueCount.toLocaleString()} genes)
                      {network.expandedUniqueCount
                        ? ` · ${network.expandedUniqueCount.toLocaleString()} unique genes expanded`
                        : ""}
                    </>
                  )}
                  {" · "}
                  {cutoffLabel.replace("Minimum ", "")} ≥{" "}
                  {lfcCutoff.toFixed(2)}
                  {sharedOnly ? " · shared only" : ""}
                </p>
              )}
              {!selectedGene && !selectedEffector && !sharedOnly && (
                <p className="scale-note">
                  Choose Top 100, 200, 500, or All screened genes. Click a
                  Unique hits node to expand effector-specific genes.
                </p>
              )}
              {screenMode === "lsd1-comparison" && (
                <p className="scale-note">
                  Showing the union of both hit lists. Shared displayed genes
                  are linked to both cell lines when they pass the active
                  cutoff. Raw scales differ, so edge strength is normalized
                  within each screen.
                </p>
              )}
            </div>
            <div className="toolbar-tools">
              <div className="network-actions" aria-label="Network navigation">
                <button
                  type="button"
                  onClick={goBackOneLevel}
                  disabled={!canGoBack}
                  title={backLabel}
                >
                  ← Back
                </button>
                <button type="button" onClick={resetExplorer}>
                  Reset explorer
                </button>
                <span className="zoom-controls" aria-label="Network zoom">
                  <button
                    type="button"
                    onClick={() =>
                      setNetworkZoom((current) => Math.max(0.75, current - 0.25))
                    }
                    disabled={networkZoom <= 0.75}
                    aria-label="Zoom out network"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => setNetworkZoom(1)}
                    aria-label="Reset network zoom"
                  >
                    {Math.round(networkZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setNetworkZoom((current) => Math.min(2.5, current + 0.25))
                    }
                    disabled={networkZoom >= 2.5}
                    aria-label="Zoom in network"
                  >
                    +
                  </button>
                </span>
              </div>
              <div className="search-box">
                <label htmlFor="gene-search">Find any gene</label>
                <div>
                  <input
                    id="gene-search"
                    list="gene-options"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") submitSearch();
                    }}
                    placeholder={
                      screenMode === "k562-panel"
                        ? "e.g. ACTR6"
                        : "e.g. Ddx19a"
                    }
                  />
                  <button onClick={submitSearch} aria-label="Search gene">
                    ↗
                  </button>
                </div>
                <datalist id="gene-options">
                  {data.genes.map((gene) => (
                    <option key={gene.gene} value={gene.gene} />
                  ))}
                </datalist>
              </div>
            </div>
          </div>

          <div className="network-canvas">
            <svg
              viewBox={`${450 - 450 / networkZoom} ${300 - 300 / networkZoom} ${900 / networkZoom} ${600 / networkZoom}`}
              role="img"
              aria-label="Interactive network of effectors and gene dependencies"
            >
              <defs>
                <filter id="soft-glow" x="-100%" y="-100%" width="300%" height="300%">
                  <feGaussianBlur stdDeviation="5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <g className="grid-lines" aria-hidden="true">
                {[100, 200, 300, 400, 500].map((y) => (
                  <line key={`h-${y}`} x1="24" y1={y} x2="876" y2={y} />
                ))}
                {[150, 300, 450, 600, 750].map((x) => (
                  <line key={`v-${x}`} x1={x} y1="24" x2={x} y2="576" />
                ))}
              </g>
              <g className="edges">
                {network.edges.map((edge) => {
                  const edgeKey = `edge-${edge.effector}-${edge.gene}`;
                  const x = (edge.from.x + edge.to.x) / 2;
                  const y = (edge.from.y + edge.to.y) / 2;
                  const edgeDetail = `${scoreType(edge.effector)} ${formatScore(
                    edge.score,
                  )}`;
                  return (
                    <g key={edgeKey}>
                      <line
                        className={`network-edge ${networkTooltip?.key === edgeKey ? "hovered" : ""} ${highlightedGene === edge.gene ? "gene-highlighted" : ""}`}
                        x1={edge.from.x}
                        y1={edge.from.y}
                        x2={edge.to.x}
                        y2={edge.to.y}
                        stroke={scoreColor(edge.score)}
                        strokeWidth={
                          0.7 +
                          relativeScoreStrength(edge.effector, edge.score) * 3.8
                        }
                        strokeOpacity={
                          0.22 +
                          relativeScoreStrength(edge.effector, edge.score) *
                            0.52
                        }
                      />
                      <line
                        className="edge-hit-area"
                        x1={edge.from.x}
                        y1={edge.from.y}
                        x2={edge.to.x}
                        y2={edge.to.y}
                        onMouseEnter={() =>
                          setNetworkTooltip({
                            key: edgeKey,
                            title: `${edge.gene} ↔ ${effectorLabel(edge.effector, screenMode)}`,
                            detail: edgeDetail,
                            x,
                            y,
                          })
                        }
                        onMouseLeave={() => setNetworkTooltip(null)}
                      >
                        <title>
                          {edge.gene} to{" "}
                          {effectorLabel(edge.effector, screenMode)}:{" "}
                          {edgeDetail}
                        </title>
                      </line>
                    </g>
                  );
                })}
              </g>
              <g className="gene-nodes">
                {network.genes.map((gene) => {
                  const focused = selectedGene?.gene === gene.gene;
                  const highlighted = highlightedGene === gene.gene;
                  const selectedStrength = selectedEffector
                    ? relativeScoreStrength(
                        selectedEffector,
                        gene.scores[selectedEffector]!,
                      )
                    : Math.max(
                        ...activeEffectors
                          .filter(
                            (effector) =>
                              gene.scores[effector] !== undefined,
                          )
                          .map((effector) =>
                            relativeScoreStrength(
                              effector,
                              gene.scores[effector]!,
                            ),
                          ),
                      );
                  const denseOverview =
                    !selectedGene &&
                    !selectedEffector &&
                    network.sharedCount > 120;
                  const radius = focused
                    ? 34
                    : highlighted
                      ? 13
                    : denseOverview
                      ? 3.5 + Math.min(5.5, selectedStrength * 5.5)
                      : 6 + Math.min(10, selectedStrength * 10);
                  return (
                    <g
                      key={gene.gene}
                      className={`gene-node ${focused ? "focused" : ""} ${highlighted ? "highlighted" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`Show scores for ${gene.gene}`}
                      onClick={() => chooseGene(gene)}
                      onMouseEnter={() =>
                        setNetworkTooltip({
                          key: `gene-${gene.gene}`,
                          title: gene.gene,
                          x: gene.x,
                          y: gene.y,
                        })
                      }
                      onMouseLeave={() => setNetworkTooltip(null)}
                      onFocus={() =>
                        setNetworkTooltip({
                          key: `gene-${gene.gene}`,
                          title: gene.gene,
                          x: gene.x,
                          y: gene.y,
                        })
                      }
                      onBlur={() => setNetworkTooltip(null)}
                      onKeyDown={(event) =>
                        keyActivate(event, () => chooseGene(gene))
                      }
                      transform={`translate(${gene.x} ${gene.y})`}
                    >
                      <title>{gene.gene}</title>
                      <circle
                        r={radius}
                        fill={
                          focused || highlighted ? "#ffffff" : "#dbe4ea"
                        }
                        filter={
                          focused || highlighted
                            ? "url(#soft-glow)"
                            : undefined
                        }
                      />
                      {(focused || highlighted || network.genes.length <= 40) && (
                        <text
                          y={focused ? 53 : highlighted ? -18 : -10}
                          textAnchor="middle"
                          className={
                            focused
                              ? "focused-label"
                              : highlighted
                                ? "highlighted-label"
                                : ""
                          }
                        >
                          {gene.gene}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
              <g className="unique-aggregate-nodes">
                {network.aggregateNodes.map((node) => {
                  const effectorPoint = network.effectors.find(
                    (entry) => entry.effector === node.effector,
                  )!;
                  const nodeKey = `unique-${node.effector}`;
                  return (
                    <g
                      key={node.effector}
                      className={`unique-aggregate-node ${node.expanded ? "expanded" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${node.expanded ? "Collapse" : "Expand"} ${node.count} unique hits for ${effectorLabel(node.effector, screenMode)}`}
                      aria-pressed={node.expanded}
                      onClick={() =>
                        setExpandedUniqueEffector((current) =>
                          current === node.effector ? null : node.effector,
                        )
                      }
                      onKeyDown={(event) =>
                        keyActivate(event, () =>
                          setExpandedUniqueEffector((current) =>
                            current === node.effector ? null : node.effector,
                          ),
                        )
                      }
                      onMouseEnter={() =>
                        setNetworkTooltip({
                          key: nodeKey,
                          title: `${node.count.toLocaleString()} unique ${effectorLabel(node.effector, screenMode)} hits`,
                          detail: node.expanded
                            ? "Click to collapse"
                            : "Click to expand",
                          x: node.x,
                          y: node.y,
                        })
                      }
                      onMouseLeave={() => setNetworkTooltip(null)}
                      transform={`translate(${node.x} ${node.y})`}
                    >
                      <line
                        x1="0"
                        y1="0"
                        x2={effectorPoint.x - node.x}
                        y2={effectorPoint.y - node.y}
                      />
                      <circle
                        r="29"
                        fill={node.expanded ? EFFECTOR_COLORS[node.effector] : "#152328"}
                        stroke={EFFECTOR_COLORS[node.effector]}
                      />
                      <text textAnchor="middle" y="-3">
                        Unique hits
                      </text>
                      <text className="unique-count" textAnchor="middle" y="11">
                        {node.count.toLocaleString()}
                      </text>
                      <title>
                        {node.count.toLocaleString()} unique hits for{" "}
                        {effectorLabel(node.effector, screenMode)}. Click to{" "}
                        {node.expanded ? "collapse" : "expand"}.
                      </title>
                    </g>
                  );
                })}
              </g>
              <g className="effector-nodes">
                {network.effectors.map(({ effector, x, y }) => (
                  <g
                    key={effector}
                    className="effector-node"
                    role="button"
                    tabIndex={0}
                    aria-label={`Show top hits for ${effectorLabel(effector, screenMode)}`}
                    onClick={() => focusEffector(effector)}
                    onKeyDown={(event) =>
                      keyActivate(event, () => focusEffector(effector))
                    }
                    transform={`translate(${x} ${y})`}
                  >
                    <circle
                      r={selectedGene ? 27 : 38}
                      fill={EFFECTOR_COLORS[effector]}
                    />
                    <circle
                      r={selectedGene ? 34 : 47}
                      fill="none"
                      stroke={EFFECTOR_COLORS[effector]}
                      strokeOpacity=".28"
                    />
                    <text textAnchor="middle" y="4">
                      {effectorNodeLabel(effector, screenMode)}
                    </text>
                  </g>
                ))}
              </g>
              {networkTooltip && (
                <g
                  className="network-tooltip"
                  aria-hidden="true"
                  transform={`translate(${Math.min(900 - networkTooltipWidth / 2 - 10, Math.max(networkTooltipWidth / 2 + 10, networkTooltip.x))} ${Math.max(58, networkTooltip.y)})`}
                >
                  <rect
                    x={-networkTooltipWidth / 2}
                    y={networkTooltip.detail ? -48 : -36}
                    width={networkTooltipWidth}
                    height={networkTooltip.detail ? 42 : 30}
                    rx="4"
                  />
                  <text
                    className="tooltip-title"
                    textAnchor="middle"
                    y={networkTooltip.detail ? -30 : -17}
                  >
                    {networkTooltip.title}
                  </text>
                  {networkTooltip.detail && (
                    <text
                      className="tooltip-detail"
                      textAnchor="middle"
                      y="-15"
                    >
                      {networkTooltip.detail}
                    </text>
                  )}
                </g>
              )}
            </svg>
            <div className="legend">
              <span>
                <i className="negative" /> Negative score
              </span>
              <span>
                <i className="positive" /> Positive score
              </span>
              <small>
                Edge width and opacity reflect each absolute score · Gene-node
                size reflects its strongest absolute score across the selected
                effectors
              </small>
            </div>
          </div>
        </section>

        <aside className="detail-panel">
          {selectedGene ? (
            <>
              <div className="panel-heading">
                <span>02</span>
                <h2>Gene profile</h2>
              </div>
              <div className="gene-title">
                <p>Coregulator</p>
                <h2>{selectedGene.gene}</h2>
                <div className="external-links">
                  {screenMode !== "nih3t3-lsd1" && (
                    <button
                      type="button"
                      onClick={() => prepareDepMapGene(selectedGene.gene)}
                    >
                      DepMap gene ↗
                    </button>
                  )}
                  <a
                    href={`https://www.ncbi.nlm.nih.gov/gene/?term=${encodeURIComponent(selectedGene.historicalGene ?? selectedGene.gene)}%5Bgene%5D${screenMode === "nih3t3-lsd1" ? "+AND+Mus+musculus%5Borgn%5D" : ""}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    NCBI Gene ↗
                  </a>
                  {screenMode !== "k562-panel" && (
                    <a href={PAPER_URL} target="_blank" rel="noreferrer">
                      Screen paper ↗
                    </a>
                  )}
                </div>
              </div>
              {screenMode === "k562-panel" ? (
                <div className="reference-context">
                  <span>Suggested DepMap reference</span>
                  <strong>K562</strong>
                  <p>BCR-ABL1+ chronic myeloid leukemia model</p>
                  <button type="button" onClick={prepareK562Context}>
                    Open K562 context ↗
                  </button>
                </div>
              ) : (
                <div className="reference-context historical-context">
                  <span>
                    {screenMode === "lsd1-comparison"
                      ? "Cross-screen context"
                      : "Historical screen context"}
                  </span>
                  <strong>
                    {screenMode === "lsd1-comparison"
                      ? "K562 ↔ NIH-3T3"
                      : "NIH-3T3"}
                  </strong>
                  <p>
                    Published LSD1 ChECS RNAi screen in mouse fibroblasts.
                  </p>
                  <a href={PAPER_URL} target="_blank" rel="noreferrer">
                    Read the publication ↗
                  </a>
                </div>
              )}
              <div className="score-list">
                {activeEffectors
                  .filter(
                    (effector) =>
                      selectedGene.scores[effector] !== undefined,
                  )
                  .map((effector) => {
                  const score = selectedGene.scores[effector]!;
                  const globalMax = Math.max(
                    Math.abs(data.metadata.summary[effector].min),
                    Math.abs(data.metadata.summary[effector].max),
                  );
                  return (
                    <button
                      key={effector}
                      onClick={() => focusEffector(effector)}
                      className="score-row"
                    >
                      <span className="score-meta">
                        <strong>{effectorLabel(effector, screenMode)}</strong>
                        <b style={{ color: scoreColor(score) }}>
                          {formatScore(score)}
                        </b>
                      </span>
                      <span className="score-track">
                        <i className="axis" />
                        <i
                          className={score < 0 ? "bar negative" : "bar positive"}
                          style={{
                            width: `${Math.max(2, (Math.abs(score) / globalMax) * 50)}%`,
                            left: score < 0 ? undefined : "50%",
                            right: score < 0 ? "50%" : undefined,
                          }}
                        />
                      </span>
                      <small>
                        {effector === "LSD1_NIH3T3"
                          ? "Published NIH-3T3 gene score"
                          : "Quantile-normalized gene LFC"}
                      </small>
                    </button>
                  );
                })}
              </div>
              {screenMode !== "nih3t3-lsd1" && (
                <section className="shrna-panel" aria-label="Individual sgRNA scores">
                  <div className="shrna-heading">
                    <div>
                      <span>K562 guide-level evidence</span>
                      <h3>Individual sgRNAs</h3>
                    </div>
                    <b>{selectedSgrnas.length}</b>
                  </div>
                  {sortedSelectedSgrnas.length ? (
                    <div className="shrna-list">
                      {sortedSelectedSgrnas.map((sgrna) => {
                        const displayEffector =
                          selectedEffector &&
                          isK562Effector(selectedEffector)
                            ? selectedEffector
                            : bestSgrnaEffector(
                                sgrna,
                                activeK562Effectors,
                                metric,
                              );
                        const displayScore =
                          sgrna.scores[displayEffector].lfc ?? 0;
                        const guideKey = `sg:${sgrna.id}`;
                        const guide15Key = `${guideKey}:15`;
                        const guide20Key = `${guideKey}:20`;
                        const expanded = expandedGuide === guideKey;
                        return (
                          <article
                            className={`shrna-item ${expanded ? "expanded" : ""}`}
                            key={sgrna.id}
                          >
                            <button
                              type="button"
                              className="shrna-summary"
                              aria-expanded={expanded}
                              onClick={() => {
                                setExpandedGuide(expanded ? null : guideKey);
                                setCopiedGuide(null);
                              }}
                            >
                              <span>
                                <strong>{sgrna.id}</strong>
                                <small className="pool-tag">
                                  {sgrna.pool
                                    ? `${sgrna.pool} · guide ${sgrna.position}`
                                    : "screen guide"}
                                </small>
                                <small className="guide-effector-label">
                                  {effectorLabel(displayEffector, screenMode)}{" "}
                                  raw LFC
                                </small>
                              </span>
                              <b style={{ color: scoreColor(displayScore) }}>
                                {formatScore(displayScore)}
                              </b>
                              <i>{expanded ? "−" : "+"}</i>
                            </button>
                            {expanded && (
                              <div className="shrna-details">
                                <span>Guide identifier</span>
                                <code>{sgrna.id}</code>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyGuideValue(sgrna.id, guideKey)
                                  }
                                >
                                  {copiedGuide === guideKey
                                    ? "Guide ID copied"
                                    : "Copy guide ID"}
                                </button>
                                <span>Per-effector scores</span>
                                <div className="sgrna-score-grid">
                                  {guideEffectors.map((effector) => {
                                    const guideScore = sgrna.scores[effector];
                                    return (
                                      <div key={effector}>
                                        <strong
                                          style={{
                                            color: EFFECTOR_COLORS[effector],
                                          }}
                                        >
                                          {effector}
                                        </strong>
                                        <b
                                          style={{
                                            color:
                                              guideScore.lfc === null
                                                ? undefined
                                                : scoreColor(guideScore.lfc),
                                          }}
                                        >
                                          {guideScore.lfc === null
                                            ? "—"
                                            : formatScore(guideScore.lfc)}
                                        </b>
                                        <small>Raw LFC</small>
                                      </div>
                                    );
                                  })}
                                </div>
                                <span>
                                  CRISPRi guide
                                  {sgrna.guide15mer
                                    ? ` (${sgrna.guide15mer.length} nt)`
                                    : ""}
                                </span>
                                {sgrna.guide15mer ? (
                                  <>
                                    <code>{sgrna.guide15mer}</code>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyGuideValue(
                                          sgrna.guide15mer,
                                          guide15Key,
                                        )
                                      }
                                    >
                                      {copiedGuide === guide15Key
                                        ? "CRISPRi guide copied"
                                        : "Copy CRISPRi guide"}
                                    </button>
                                  </>
                                ) : (
                                  <p>No CRISPRi sequence was found.</p>
                                )}
                                <span>
                                  CRISPRko guide
                                  {sgrna.guide20mer
                                    ? ` (${sgrna.guide20mer.length} nt)`
                                    : ""}
                                </span>
                                {sgrna.guide20mer ? (
                                  <>
                                    <code>{sgrna.guide20mer}</code>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyGuideValue(
                                          sgrna.guide20mer,
                                          guide20Key,
                                        )
                                      }
                                    >
                                      {copiedGuide === guide20Key
                                        ? "CRISPRko guide copied"
                                        : "Copy CRISPRko guide"}
                                    </button>
                                  </>
                                ) : (
                                  <p>No CRISPRko sequence was found.</p>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="shrna-empty">
                      No K562 sgRNA rows are linked to this gene in the supplied
                      workbook.
                    </p>
                  )}
                </section>
              )}
              {screenMode !== "k562-panel" && (
                <section className="shrna-panel" aria-label="Individual shRNA scores">
                  <div className="shrna-heading">
                    <div>
                      <span>NIH-3T3 guide-level evidence</span>
                      <h3>Individual shRNAs</h3>
                    </div>
                    <b>{selectedShrnas.length}</b>
                  </div>
                  {selectedShrnas.length ? (
                    <div className="shrna-list">
                      {selectedShrnas.map((shrna) => {
                        const guideKey = `sh:${shrna.name}`;
                        const expanded = expandedGuide === guideKey;
                        return (
                          <article
                            className={`shrna-item ${expanded ? "expanded" : ""}`}
                            key={shrna.name}
                          >
                            <button
                              type="button"
                              className="shrna-summary"
                              aria-expanded={expanded}
                              onClick={() => {
                                setExpandedGuide(expanded ? null : guideKey);
                                setCopiedGuide(null);
                              }}
                            >
                              <span>
                                <strong>{shrna.name}</strong>
                                <small className={`pool-tag ${shrna.poolCategory.replace(" ", "-")}`}>
                                  {shrna.poolCategory}
                                </small>
                              </span>
                              <b style={{ color: scoreColor(shrna.score) }}>
                                {formatScore(shrna.score)}
                              </b>
                              <i>{expanded ? "−" : "+"}</i>
                            </button>
                            {expanded && (
                              <div className="shrna-details">
                                <span>shRNA LN ratio</span>
                                <strong>{formatScore(shrna.score)}</strong>
                                <span>Guide sequence</span>
                                {shrna.guide ? (
                                  <>
                                    <code>{shrna.guide}</code>
                                    {shrna.guideStatus === "ambiguous base" && (
                                      <small>
                                        Contains an ambiguous N base in the
                                        supplied workbook.
                                      </small>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyGuideValue(shrna.guide, guideKey)
                                      }
                                    >
                                      {copiedGuide === guideKey
                                        ? "Sequence copied"
                                        : "Copy guide sequence"}
                                    </button>
                                  </>
                                ) : (
                                  <p>
                                    No guide sequence was supplied for this
                                    control entry.
                                  </p>
                                )}
                                <span>Workbook pool</span>
                                <strong>{shrna.pool}</strong>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="shrna-empty">
                      No guide-level rows are linked to this gene in the
                      supplied workbook.
                    </p>
                  )}
                </section>
              )}
              <button
                className="back-button"
                onClick={goBackOneLevel}
              >
                ← Back to network
              </button>
            </>
          ) : (
            <>
              <div className="panel-heading">
                <span>02</span>
                <h2>Genes in network</h2>
              </div>
              <div className="hit-context">
                <h3>{visibleTopHits.length.toLocaleString()} displayed genes</h3>
                <p>
                  Every gene node currently visible in the network is listed
                  below. Hover or focus a row to locate it in the graph.
                </p>
              </div>
              <div className="hit-list-header" role="row">
                <span role="columnheader">#</span>
                <span role="columnheader">Gene</span>
                <span role="columnheader">Score</span>
                <span role="columnheader">Effector</span>
                <span role="columnheader">DepMap</span>
              </div>
              <ol className="hit-list">
                {visibleTopHits.map((gene, index) => {
                  const effector =
                    selectedEffector ??
                    bestEffectorForGene(gene, activeEffectors, metric);
                  return (
                    <li
                      key={gene.gene}
                      onMouseEnter={() => setHighlightedGene(gene.gene)}
                      onMouseLeave={() => setHighlightedGene(null)}
                      onFocus={() => setHighlightedGene(gene.gene)}
                      onBlur={() => setHighlightedGene(null)}
                    >
                      <div className="hit-row">
                        <button onClick={() => chooseGene(gene)}>
                          <span>{String(index + 1).padStart(2, "0")}</span>
                          <strong>{gene.gene}</strong>
                          <b
                            style={{
                              color: scoreColor(gene.scores[effector]!),
                            }}
                          >
                            {formatScore(gene.scores[effector]!)}
                          </b>
                          <small>{effectorLabel(effector, screenMode)}</small>
                        </button>
                        {screenMode !== "nih3t3-lsd1" && (
                          <button
                            type="button"
                            className="depmap-mini"
                            onClick={() => prepareDepMapGene(gene.gene)}
                            aria-label={`Open ${gene.gene} in DepMap`}
                            title={`Open ${gene.gene} in DepMap`}
                          >
                            DM↗
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
              {!visibleTopHits.length && (
                <p className="hit-list-empty">
                  No gene nodes are currently displayed. Adjust the filters or
                  expand a Unique hits node.
                </p>
              )}
            </>
          )}
        </aside>
      </section>

      <section className="about" id="about">
        <div>
          <p className="eyebrow">About the dataset</p>
          <h2>Establishment, maintenance, and an LSD1 cross-screen reference.</h2>
        </div>
        <div className="about-grid">
          <article>
            <span>01</span>
            <h3>Two K562 screen phases</h3>
            <p>
              The establishment atlas covers five effectors. The maintenance
              atlas covers CBX3 and KRAB after repression has been established.
              Gene-level LFC values are quantile-normalized separately within
              each phase. The interactive analysis and filters focus on LFC.
              Blue marks negative values; coral marks positive values.
            </p>
          </article>
          <article>
            <span>02</span>
            <h3>LSD1 cross-comparison</h3>
            <p>
              The comparison view includes the 1,200-gene union of both
              screens. The 1,039 shared gene symbols can connect to both cell
              lines, while screen-specific hits connect only to the experiment
              in which they were measured.
            </p>
          </article>
          <article>
            <span>03</span>
            <h3>Guide-level evidence</h3>
            <p>
              Each K562 phase includes 3,709 individual sgRNA combinations with
              raw LFC values for its screened effectors. The same designs link
              each combination to its 15-mer CRISPRi and 20-mer CRISPRko guide
              sequence from the supplied library. NIH-3T3 includes shRNA LN
              ratios, pool annotations, and supplied guide sequences.{" "}
              <a href={PAPER_URL} target="_blank" rel="noreferrer">
                Read the published study ↗
              </a>
            </p>
          </article>
        </div>
      </section>

      <section className="impressum" id="impressum">
        <div>
          <p className="eyebrow">Impressum</p>
          <h2>Site information</h2>
        </div>
        <div className="impressum-grid">
          <div>
            <strong>Content responsibility</strong>
            <p>
              PD Dr. Philipp Rathert<br />
              Institute of Biochemistry · Department of Molecular Biochemistry<br />
              University of Stuttgart
            </p>
          </div>
          <div>
            <strong>Contact</strong>
            <p>
              Allmandring 31 · 70569 Stuttgart · Germany<br />
              Telephone: +49 711 685 64388
            </p>
          </div>
          <div>
            <strong>Institutional notice</strong>
            <p>
              <a
                href="https://www.uni-stuttgart.de/impressum/"
                target="_blank"
                rel="noreferrer"
              >
                University of Stuttgart legal notice ↗
              </a>
            </p>
          </div>
        </div>
      </section>

      <footer>
        <span>Coregulator Atlas</span>
        <p>
          Functional dependency data for exploratory research use.
          {accessCount !== null && (
            <small>{accessCount.toLocaleString()} page accesses</small>
          )}
        </p>
        <span className="footer-links">
          <a href="#impressum">Impressum</a>
          <a href="#top">Return to top ↑</a>
        </span>
      </footer>

      {externalTarget && (
        <div
          className="external-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="external-modal-title"
          onClick={() => setExternalTarget(null)}
        >
          <div
            className="external-modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="eyebrow">External resource</p>
            <h2 id="external-modal-title">Open {externalTarget.label}?</h2>
            <p>
              DepMap runs a browser verification check that can be unstable in
              embedded browsers. Continue in this tab, or copy the URL and open
              it in your regular browser.
            </p>
            <div className="external-modal-actions">
              <a href={externalTarget.url}>Continue in this tab</a>
              <button type="button" onClick={copyExternalUrl}>
                {copiedExternal ? "URL copied" : "Copy URL"}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => setExternalTarget(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
