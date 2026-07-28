"""Build the public K562 gene- and guide-level datasets from the 4PR sources."""

from __future__ import annotations

import csv
import json
import math
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

from openpyxl import load_workbook


EFFECTORS = ("CBX3", "Dnmt3a", "EED", "KRAB", "LSD1")
GENE_FILES = {
    "CBX3": "CBX3_gene.xlsx",
    "Dnmt3a": "Dnmt3a_goodrep_gene.xlsx",
    "EED": "EED_goodrep_gene.xlsx",
    "KRAB": "KRAB_gene.xlsx",
    "LSD1": "LSD1_gene.xlsx",
}
SGRNA_FILES = {
    "CBX3": "sgRNA_CBX3.xlsx",
    "Dnmt3a": "Dnmt3a_goodrep_sgRNA.csv",
    "EED": "EED_goodrep_sgRNA.csv",
    "KRAB": "KRAB_sgRNA.xlsx",
    "LSD1": "LSD1_sgRNA.xlsx",
}
LIBRARY_FILE = "library_new.xlsx"
MAINTENANCE_EFFECTORS = ("CBX3", "KRAB")
MAINTENANCE_GENE_FILES = {
    "CBX3": "CBX3off_gene.xlsx",
    "KRAB": "KRABoff_gene.xlsx",
}
MAINTENANCE_SGRNA_FILES = {
    "CBX3": "CBX3off_sgRNA.csv",
    "KRAB": "KRABoff_sgRNA.csv",
}


def finite_number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def normalized_header(value):
    return re.sub(r"[^a-z0-9]+", "", str(value or "").strip().lower())


def canonical_identifier(value):
    return re.sub(r"[^A-Z0-9]+", "", str(value or "").upper())


def read_xlsx_rows(file_path, sheet_index=0):
    workbook = load_workbook(file_path, read_only=True, data_only=True)
    sheet = workbook.worksheets[sheet_index]
    iterator = sheet.iter_rows(values_only=True)
    headers = list(next(iterator))
    return headers, list(iterator), sheet.title


def read_csv_rows(file_path):
    with file_path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.reader(handle, delimiter=";")
        headers = next(reader)
        return headers, list(reader), "CSV"


def column_index(headers, expected):
    normalized = [normalized_header(value) for value in headers]
    if expected in normalized:
        return normalized.index(expected)
    if expected == "sgid":
        for index, value in enumerate(normalized):
            if "sgid" in value:
                return index
    raise ValueError(f"Could not locate {expected!r} in headers: {headers}")


def read_gene_file(file_path):
    headers, rows, sheet_name = read_xlsx_rows(file_path)
    gene_index = column_index(headers, "gene")
    lfc_index = column_index(headers, "logfc")
    p_value_index = column_index(headers, "pts")
    records = {}
    for row in rows:
        gene = str(row[gene_index] or "").strip()
        lfc = finite_number(row[lfc_index])
        p_value = finite_number(row[p_value_index])
        if not gene or lfc is None or p_value is None:
            continue
        key = gene.upper()
        if key in records:
            raise ValueError(f"Duplicate gene {gene} in {file_path.name}")
        records[key] = {"gene": gene, "lfc": lfc, "pValue": p_value}
    return records, sheet_name


def quantile_normalize(matrix):
    row_count = len(matrix)
    column_count = len(matrix[0])
    sorted_columns = []
    for column in range(column_count):
        sorted_columns.append(sorted(matrix[row][column] for row in range(row_count)))
    rank_means = [
        statistics.fmean(sorted_columns[column][rank] for column in range(column_count))
        for rank in range(row_count)
    ]
    normalized = [[0.0] * column_count for _ in range(row_count)]
    for column in range(column_count):
        ordered = sorted(
            ((matrix[row][column], row) for row in range(row_count)),
            key=lambda item: (item[0], item[1]),
        )
        start = 0
        while start < row_count:
            end = start + 1
            while end < row_count and ordered[end][0] == ordered[start][0]:
                end += 1
            normalized_value = statistics.fmean(rank_means[start:end])
            for _, original_row in ordered[start:end]:
                normalized[original_row][column] = normalized_value
            start = end
    return normalized


def summary(values):
    return {
        "min": min(values),
        "max": max(values),
        "mean": statistics.fmean(values),
        "measured": len(values),
    }


def read_sgrna_file(file_path):
    if file_path.suffix.lower() == ".csv":
        headers, rows, sheet_name = read_csv_rows(file_path)
    else:
        headers, rows, sheet_name = read_xlsx_rows(file_path)
    gene_index = column_index(headers, "gene")
    sgrna_index = column_index(headers, "sgid")
    lfc_index = column_index(headers, "logfc")
    p_value_index = column_index(headers, "pts")
    records = {}
    for row in rows:
        gene = str(row[gene_index] or "").strip()
        sgrna_id = str(row[sgrna_index] or "").strip()
        lfc = finite_number(row[lfc_index])
        p_value = finite_number(row[p_value_index])
        if not gene or not sgrna_id or lfc is None or p_value is None:
            continue
        key = canonical_identifier(sgrna_id)
        if key in records:
            raise ValueError(f"Duplicate sgRNA {sgrna_id} in {file_path.name}")
        records[key] = {
            "gene": gene,
            "id": sgrna_id,
            "lfc": lfc,
            "pValue": p_value,
        }
    return records, sheet_name


def library_sequence_maps(file_path):
    workbook = load_workbook(file_path, read_only=True, data_only=True)
    library = workbook["Sheet1"]
    library_rows = library.iter_rows(values_only=True)
    headers = list(next(library_rows))
    identifier_index = column_index(headers, "sgrnatsstarget")
    guide_15_index = column_index(headers, "crisprisgrna")
    guide_20_index = column_index(headers, "crisprkosgrna")
    guide_15_by_id = {}
    guide_20_by_id = {}
    for row in library_rows:
        identifier = canonical_identifier(row[identifier_index])
        sequence = str(row[guide_15_index] or "").strip().upper()
        if identifier and sequence:
            guide_15_by_id[identifier] = sequence
        sequence = str(row[guide_20_index] or "").strip().upper()
        if identifier and sequence:
            guide_20_by_id[identifier] = sequence
    return guide_15_by_id, guide_20_by_id


def parse_pool_and_position(sgrna_id):
    match = re.search(r"_(P1P2|P1|P2)_(\d+)$", sgrna_id, re.IGNORECASE)
    if not match:
        return None, None
    return match.group(1).upper(), int(match.group(2))


def format_number(value):
    return f"{value:.12g}"


def write_gene_outputs(
    output_dir,
    genes,
    metadata,
    effectors,
    json_name="screen-data-quantile.json",
    csv_name="screen-data-quantile.csv",
    fallback_names=True,
):
    json_path = output_dir / json_name
    csv_path = output_dir / csv_name
    payload = {"metadata": metadata, "genes": genes}
    json_text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    json_path.write_text(json_text, encoding="utf-8")
    if fallback_names:
        (output_dir / "screen-data.json").write_text(json_text, encoding="utf-8")

    headers = ["Gene"]
    for effector in effectors:
        headers.extend(
            [f"Quantile-normalized LFC {effector}", f"Two-sided p-value {effector}"]
        )
    rows = [headers]
    for record in genes:
        row = [record["gene"]]
        for effector in effectors:
            row.extend(
                [
                    format_number(record["scores"][effector]),
                    format_number(record["pValues"][effector]),
                ]
            )
        rows.append(row)
    paths = [csv_path]
    if fallback_names:
        paths.append(output_dir / "screen-data.csv")
    for path in paths:
        with path.open("w", encoding="utf-8", newline="") as handle:
            csv.writer(handle).writerows(rows)


def write_sgrna_outputs(
    output_dir,
    records,
    metadata,
    effectors,
    json_name="k562-sgrnas.json",
    csv_name="k562-sgrnas.csv",
):
    json_path = output_dir / json_name
    csv_path = output_dir / csv_name
    grouped = defaultdict(list)
    for record in records:
        grouped[record["gene"].upper()].append(record)
    for gene_records in grouped.values():
        gene_records.sort(key=lambda item: item["id"])
    payload = {
        "metadata": metadata,
        "sgrnasByGene": dict(sorted(grouped.items())),
    }
    json_path.write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False),
        encoding="utf-8",
    )

    headers = [
        "gene",
        "sgRNA ID",
        "pool",
        "position",
        "15-mer guide sequence",
        "20-mer guide sequence",
    ]
    for effector in effectors:
        headers.extend([f"Raw LFC {effector}", f"Two-sided p-value {effector}"])
    with csv_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(headers)
        for record in records:
            row = [
                record["gene"],
                record["id"],
                record["pool"] or "",
                record["position"] or "",
                record["guide15mer"] or "",
                record["guide20mer"] or "",
            ]
            for effector in effectors:
                score = record["scores"][effector]
                row.extend(
                    [
                        "" if score["lfc"] is None else format_number(score["lfc"]),
                        ""
                        if score["pValue"] is None
                        else format_number(score["pValue"]),
                    ]
                )
            writer.writerow(row)


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: build_k562_data.py SOURCE_DIR OUTPUT_DIR")
    source_dir = Path(sys.argv[1])
    output_dir = Path(sys.argv[2])
    output_dir.mkdir(parents=True, exist_ok=True)

    gene_tables = {}
    gene_sheets = {}
    for effector, filename in GENE_FILES.items():
        gene_tables[effector], gene_sheets[effector] = read_gene_file(
            source_dir / filename
        )
    gene_sets = {effector: set(table) for effector, table in gene_tables.items()}
    common_genes = set.intersection(*gene_sets.values())
    union_genes = set.union(*gene_sets.values())
    if len(common_genes) != 1136:
        raise ValueError(
            f"Expected 1,136 shared screen genes, found {len(common_genes)}"
        )

    gene_keys = sorted(common_genes)
    raw_matrix = [
        [gene_tables[effector][gene]["lfc"] for effector in EFFECTORS]
        for gene in gene_keys
    ]
    normalized_matrix = quantile_normalize(raw_matrix)
    genes = []
    for row_index, gene_key in enumerate(gene_keys):
        genes.append(
            {
                "gene": gene_tables[EFFECTORS[0]][gene_key]["gene"],
                "scores": {
                    effector: normalized_matrix[row_index][column]
                    for column, effector in enumerate(EFFECTORS)
                },
                "pValues": {
                    effector: gene_tables[effector][gene_key]["pValue"]
                    for effector in EFFECTORS
                },
            }
        )

    score_summary = {
        effector: summary(
            [record["scores"][effector] for record in genes]
        )
        for effector in EFFECTORS
    }
    gene_metadata = {
        "title": "Transcriptional effector coregulator dependency screen",
        "analysisMethod": "quantile-normalized",
        "analysisLabel": "Quantile-normalized gene LFC",
        "sourceWorkbook": "Individual effector gene-level screen files",
        "sourceWorkbooks": [GENE_FILES[effector] for effector in EFFECTORS],
        "generatedFromCachedValues": False,
        "effectors": list(EFFECTORS),
        "geneCount": len(genes),
        "scoreCount": len(genes) * len(EFFECTORS),
        "hasPValues": True,
        "pValueField": "Two-sided p-value (p_ts)",
        "quantileNormalization": (
            "Each effector's gene-level log2 fold-change distribution was sorted; "
            "the mean value at each rank across the five screens was assigned back "
            "to genes, with tied raw values receiving the mean normalized rank."
        ),
        "fields": {
            "scores": "Quantile-normalized gene-level log2 fold-change (LFC)",
            "pValues": "Two-sided gene-level p-value (p_ts) from the corresponding effector file",
        },
        "summary": score_summary,
    }
    gene_metadata["screenPhase"] = "establishment"
    write_gene_outputs(output_dir, genes, gene_metadata, EFFECTORS)

    sgrna_tables = {}
    sgrna_sheets = {}
    for effector, filename in SGRNA_FILES.items():
        sgrna_tables[effector], sgrna_sheets[effector] = read_sgrna_file(
            source_dir / filename
        )
    sgrna_sets = {effector: set(table) for effector, table in sgrna_tables.items()}
    all_sgrnas = set.union(*sgrna_sets.values())
    shared_sgrnas = set.intersection(*sgrna_sets.values())
    guide_15_by_id, guide_20_by_id = library_sequence_maps(source_dir / LIBRARY_FILE)

    sgrna_records = []
    gene_conflicts = []
    for sgrna_key in sorted(all_sgrnas):
        source_rows = [
            sgrna_tables[effector][sgrna_key]
            for effector in EFFECTORS
            if sgrna_key in sgrna_tables[effector]
        ]
        genes_for_id = {row["gene"].upper() for row in source_rows}
        if len(genes_for_id) != 1:
            gene_conflicts.append((sgrna_key, sorted(genes_for_id)))
        primary = source_rows[0]
        pool, position = parse_pool_and_position(primary["id"])
        guide_15 = guide_15_by_id.get(sgrna_key)
        guide_20 = guide_20_by_id.get(sgrna_key)
        sgrna_records.append(
            {
                "gene": primary["gene"],
                "id": primary["id"],
                "pool": pool,
                "position": position,
                "guide15mer": guide_15,
                "guide20mer": guide_20,
                "guideSequenceStatus": (
                    "supplied"
                    if guide_15 and guide_20
                    else "partially supplied"
                    if guide_15 or guide_20
                    else "not supplied"
                ),
                "scores": {
                    effector: {
                        "lfc": sgrna_tables[effector].get(sgrna_key, {}).get("lfc"),
                        "pValue": sgrna_tables[effector]
                        .get(sgrna_key, {})
                        .get("pValue"),
                    }
                    for effector in EFFECTORS
                },
            }
        )
    if gene_conflicts:
        raise ValueError(f"sgRNA-to-gene conflicts: {gene_conflicts[:5]}")

    both_guides = sum(
        bool(record["guide15mer"] and record["guide20mer"])
        for record in sgrna_records
    )
    guide_15_count = sum(bool(record["guide15mer"]) for record in sgrna_records)
    guide_20_count = sum(bool(record["guide20mer"]) for record in sgrna_records)
    guide_metadata = {
        "sourceWorkbook": "Individual effector sgRNA-level screen files",
        "sourceWorkbooks": [SGRNA_FILES[effector] for effector in EFFECTORS],
        "sourceLibraryWorkbook": LIBRARY_FILE,
        "sourceSheets": sgrna_sheets,
        "sgrnaCount": len(sgrna_records),
        "sharedAcrossAllEffectors": len(shared_sgrnas),
        "geneCount": len({record["gene"].upper() for record in sgrna_records}),
        "guide15merCount": guide_15_count,
        "guide20merCount": guide_20_count,
        "completeGuidePairCount": both_guides,
        "effectors": list(EFFECTORS),
        "scoreFields": {
            "lfc": "Raw sgRNA-level log2 fold-change from the corresponding effector file",
            "pValue": "Two-sided sgRNA-level p-value (p_ts) from the corresponding effector file",
        },
    }
    guide_metadata["screenPhase"] = "establishment"
    write_sgrna_outputs(output_dir, sgrna_records, guide_metadata, EFFECTORS)

    maintenance_gene_tables = {}
    maintenance_gene_sheets = {}
    for effector, filename in MAINTENANCE_GENE_FILES.items():
        (
            maintenance_gene_tables[effector],
            maintenance_gene_sheets[effector],
        ) = read_gene_file(source_dir / filename)
    maintenance_gene_sets = {
        effector: set(table) for effector, table in maintenance_gene_tables.items()
    }
    maintenance_common_genes = set.intersection(*maintenance_gene_sets.values())
    maintenance_union_genes = set.union(*maintenance_gene_sets.values())
    if len(maintenance_common_genes) != 1146:
        raise ValueError(
            "Expected 1,146 shared maintenance genes, "
            f"found {len(maintenance_common_genes)}"
        )

    maintenance_gene_keys = sorted(maintenance_common_genes)
    maintenance_raw_matrix = [
        [
            maintenance_gene_tables[effector][gene]["lfc"]
            for effector in MAINTENANCE_EFFECTORS
        ]
        for gene in maintenance_gene_keys
    ]
    maintenance_normalized_matrix = quantile_normalize(maintenance_raw_matrix)
    maintenance_genes = []
    for row_index, gene_key in enumerate(maintenance_gene_keys):
        maintenance_genes.append(
            {
                "gene": maintenance_gene_tables[MAINTENANCE_EFFECTORS[0]][gene_key][
                    "gene"
                ],
                "scores": {
                    effector: maintenance_normalized_matrix[row_index][column]
                    for column, effector in enumerate(MAINTENANCE_EFFECTORS)
                },
                "pValues": {
                    effector: maintenance_gene_tables[effector][gene_key]["pValue"]
                    for effector in MAINTENANCE_EFFECTORS
                },
            }
        )
    maintenance_summary = {
        effector: summary(
            [record["scores"][effector] for record in maintenance_genes]
        )
        for effector in MAINTENANCE_EFFECTORS
    }
    maintenance_gene_metadata = {
        "title": "Transcriptional effector maintenance dependency screen",
        "analysisMethod": "quantile-normalized",
        "analysisLabel": "Quantile-normalized maintenance gene LFC",
        "screenPhase": "maintenance",
        "sourceWorkbook": "Individual maintenance gene-level screen files",
        "sourceWorkbooks": [
            MAINTENANCE_GENE_FILES[effector]
            for effector in MAINTENANCE_EFFECTORS
        ],
        "generatedFromCachedValues": False,
        "effectors": list(MAINTENANCE_EFFECTORS),
        "geneCount": len(maintenance_genes),
        "scoreCount": len(maintenance_genes) * len(MAINTENANCE_EFFECTORS),
        "hasPValues": True,
        "pValueField": "Two-sided p-value (p_ts)",
        "quantileNormalization": (
            "Each maintenance screen's gene-level log2 fold-change distribution "
            "was sorted; the mean value at each rank across CBX3 and KRAB was "
            "assigned back to genes, with tied raw values receiving the mean "
            "normalized rank."
        ),
        "fields": {
            "scores": "Quantile-normalized maintenance gene-level log2 fold-change (LFC)",
            "pValues": "Two-sided gene-level p-value (p_ts) from the corresponding maintenance file",
        },
        "summary": maintenance_summary,
    }
    write_gene_outputs(
        output_dir,
        maintenance_genes,
        maintenance_gene_metadata,
        MAINTENANCE_EFFECTORS,
        "screen-data-maintenance-quantile.json",
        "screen-data-maintenance-quantile.csv",
        fallback_names=False,
    )

    maintenance_sgrna_tables = {}
    maintenance_sgrna_sheets = {}
    for effector, filename in MAINTENANCE_SGRNA_FILES.items():
        (
            maintenance_sgrna_tables[effector],
            maintenance_sgrna_sheets[effector],
        ) = read_sgrna_file(source_dir / filename)
    maintenance_sgrna_sets = {
        effector: set(table)
        for effector, table in maintenance_sgrna_tables.items()
    }
    maintenance_all_sgrnas = set.union(*maintenance_sgrna_sets.values())
    maintenance_shared_sgrnas = set.intersection(*maintenance_sgrna_sets.values())
    maintenance_sgrna_records = []
    maintenance_gene_conflicts = []
    for sgrna_key in sorted(maintenance_all_sgrnas):
        source_rows = [
            maintenance_sgrna_tables[effector][sgrna_key]
            for effector in MAINTENANCE_EFFECTORS
            if sgrna_key in maintenance_sgrna_tables[effector]
        ]
        genes_for_id = {row["gene"].upper() for row in source_rows}
        if len(genes_for_id) != 1:
            maintenance_gene_conflicts.append((sgrna_key, sorted(genes_for_id)))
        primary = source_rows[0]
        pool, position = parse_pool_and_position(primary["id"])
        guide_15 = guide_15_by_id.get(sgrna_key)
        guide_20 = guide_20_by_id.get(sgrna_key)
        maintenance_sgrna_records.append(
            {
                "gene": primary["gene"],
                "id": primary["id"],
                "pool": pool,
                "position": position,
                "guide15mer": guide_15,
                "guide20mer": guide_20,
                "guideSequenceStatus": (
                    "supplied"
                    if guide_15 and guide_20
                    else "partially supplied"
                    if guide_15 or guide_20
                    else "not supplied"
                ),
                "scores": {
                    effector: {
                        "lfc": maintenance_sgrna_tables.get(effector, {})
                        .get(sgrna_key, {})
                        .get("lfc"),
                        "pValue": maintenance_sgrna_tables.get(effector, {})
                        .get(sgrna_key, {})
                        .get("pValue"),
                    }
                    for effector in EFFECTORS
                },
            }
        )
    if maintenance_gene_conflicts:
        raise ValueError(
            f"Maintenance sgRNA-to-gene conflicts: {maintenance_gene_conflicts[:5]}"
        )
    maintenance_guide_15_count = sum(
        bool(record["guide15mer"]) for record in maintenance_sgrna_records
    )
    maintenance_guide_20_count = sum(
        bool(record["guide20mer"]) for record in maintenance_sgrna_records
    )
    maintenance_both_guides = sum(
        bool(record["guide15mer"] and record["guide20mer"])
        for record in maintenance_sgrna_records
    )
    maintenance_guide_metadata = {
        "sourceWorkbook": "Individual maintenance sgRNA-level screen files",
        "sourceWorkbooks": [
            MAINTENANCE_SGRNA_FILES[effector]
            for effector in MAINTENANCE_EFFECTORS
        ],
        "sourceLibraryWorkbook": LIBRARY_FILE,
        "sourceSheets": maintenance_sgrna_sheets,
        "screenPhase": "maintenance",
        "sgrnaCount": len(maintenance_sgrna_records),
        "sharedAcrossAllEffectors": len(maintenance_shared_sgrnas),
        "geneCount": len(
            {record["gene"].upper() for record in maintenance_sgrna_records}
        ),
        "guide15merCount": maintenance_guide_15_count,
        "guide20merCount": maintenance_guide_20_count,
        "completeGuidePairCount": maintenance_both_guides,
        "effectors": list(MAINTENANCE_EFFECTORS),
        "scoreFields": {
            "lfc": "Raw sgRNA-level log2 fold-change from the corresponding maintenance file",
            "pValue": "Two-sided sgRNA-level p-value (p_ts) from the corresponding maintenance file",
        },
    }
    write_sgrna_outputs(
        output_dir,
        maintenance_sgrna_records,
        maintenance_guide_metadata,
        MAINTENANCE_EFFECTORS,
        "k562-sgrnas-maintenance.json",
        "k562-sgrnas-maintenance.csv",
    )

    sorted_distributions = [
        sorted(record["scores"][effector] for record in genes)
        for effector in EFFECTORS
    ]
    max_distribution_difference = max(
        abs(sorted_distributions[0][index] - sorted_distributions[column][index])
        for column in range(1, len(EFFECTORS))
        for index in range(len(genes))
    )
    report = {
        "geneRowsByEffector": {
            effector: len(gene_tables[effector]) for effector in EFFECTORS
        },
        "geneIntersection": len(common_genes),
        "geneUnion": len(union_genes),
        "genesOutsideIntersection": {
            effector: sorted(gene_sets[effector] - common_genes)
            for effector in EFFECTORS
        },
        "quantileDistributionMaxDifference": max_distribution_difference,
        "normalizedSummary": score_summary,
        "sgrnaRowsByEffector": {
            effector: len(sgrna_tables[effector]) for effector in EFFECTORS
        },
        "sgrnaIntersection": len(shared_sgrnas),
        "sgrnaUnion": len(all_sgrnas),
        "libraryCrispriLengthCounts": dict(
            sorted(Counter(len(value) for value in guide_15_by_id.values()).items())
        ),
        "matchedCrispriLengthCounts": dict(
            sorted(
                Counter(
                    len(record["guide15mer"])
                    for record in sgrna_records
                    if record["guide15mer"]
                ).items()
            )
        ),
        "libraryCrisprkoLengthCounts": dict(
            sorted(
                Counter(
                    len(value) for value in guide_20_by_id.values() if value
                ).items()
            )
        ),
        "matchedCrisprkoLengthCounts": dict(
            sorted(
                Counter(
                    len(record["guide20mer"])
                    for record in sgrna_records
                    if record["guide20mer"]
                ).items()
            )
        ),
        "matchedCrispriGuides": guide_15_count,
        "matchedCrisprkoGuides": guide_20_count,
        "matchedGuidePairs": both_guides,
        "maintenance": {
            "geneRowsByEffector": {
                effector: len(maintenance_gene_tables[effector])
                for effector in MAINTENANCE_EFFECTORS
            },
            "geneIntersection": len(maintenance_common_genes),
            "geneUnion": len(maintenance_union_genes),
            "sgrnaRowsByEffector": {
                effector: len(maintenance_sgrna_tables[effector])
                for effector in MAINTENANCE_EFFECTORS
            },
            "sgrnaIntersection": len(maintenance_shared_sgrnas),
            "sgrnaUnion": len(maintenance_all_sgrnas),
            "matchedCrispriGuides": maintenance_guide_15_count,
            "matchedCrisprkoGuides": maintenance_guide_20_count,
            "matchedGuidePairs": maintenance_both_guides,
        },
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
