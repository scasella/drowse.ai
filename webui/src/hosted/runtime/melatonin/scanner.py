"""Portable scanner runtime. Keep this file standalone, mirrored by emit.py."""

import math
import re
from collections import Counter
from collections.abc import Iterator


def _code_lines(lines: list[str], stats: Counter) -> Iterator[str]:
    """Mask literals and comments, carrying triple quotes across lines."""
    quote = ""
    for line in lines:
        clean = []
        i = 0
        while i < len(line):
            c = line[i]
            if quote:
                if c == "\\":
                    i += 2
                    continue
                if line.startswith(quote, i):
                    i += len(quote)
                    quote = ""
                    continue
            elif c == "#" or line.startswith("//", i):
                stats["comments"] += 1
                break
            elif c in ("'", '"'):
                quote = c * 3 if line.startswith(c * 3, i) else c
                stats["docstrings"] += len(quote) == 3
                clean.append(" ")
                i += len(quote)
                continue
            else:
                clean.append(c)
            i += 1
        if len(quote) == 1:
            quote = ""
        yield "".join(clean).replace("\t", "    ")


def features(text: str, domain: str) -> dict[str, float]:
    words = re.findall("[a-zA-Z_][a-zA-Z_0-9]*", text)
    counts = Counter(w.lower() for w in words)
    n = len(words)
    lines = text.split("\n")
    row: dict[str, float] = dict(chars=len(text), words=n, unique=len(counts), lines=len(lines))

    def count(group: str) -> int:
        return sum(counts[w] for w in group.split())

    if domain == "prose":
        row.update(
            hedges=count("may might could probably possibly maybe perhaps apparently likely uncertain seems"),
            certainty=count("always never certainly clearly definitely absolutely must"),
            negation=count("no not neither nor without"),
            questions=text.count("?"),
            exclamations=text.count("!"),
            commas=text.count(","),
            periods=text.count("."),
            diversity=len(counts) / max(1, n),
            entropy=-sum(v / n * math.log2(v / n) for v in counts.values()),
        )
    elif domain == "trace":
        row.update(
            turns=count("user assistant system observation"),
            errors=count("error failed failure traceback exception timeout"),
            retries=count("retry retries again retrying attempt"),
            tools=count("tool tool_call tool_calls function_call action command"),
            successes=count("ok passed success done"),
            repeated_lines=len(lines) - len(set(lines)),
        )
    elif domain == "code":
        # Reduced statement tree. Each stack entry is an enclosing suite
        # (indent, node index). Ignore comments and string literals. This
        # grammar also accepts incomplete snippets in logs and editor buffers.
        # Store the portable AST as (kind, parent index). A parent index
        # lets us count direct handler exits without retaining source text.
        nodes: list[tuple[str, int]] = []
        suites: list[tuple[int, int]] = []
        depth = branches = loops = exceptions = returns = functions = nested_returns = 0
        names: set[str] = set()
        stats = Counter()
        braces = calls = 0
        for clean in _code_lines(lines, stats):
            for c in clean:
                braces = max(0, braces + (c == "{") - (c == "}"))
                depth = max(depth, braces)
            calls += len(re.findall(r"[a-zA-Z_][a-zA-Z_0-9]*\s*\(", clean))
            tokens = re.findall("[A-Za-z_][A-Za-z_0-9]*", clean)
            if not tokens:
                continue
            names.update(tokens)
            indent = len(clean) - len(clean.lstrip(" "))
            while suites and suites[-1][0] >= indent:
                suites.pop()
            kind = tokens[1] if tokens[0] == "async" and len(tokens) > 1 else tokens[0]
            nodes.append((kind, suites[-1][1] if suites else -1))
            branches += kind in ("if", "elif", "case")
            loops += kind in ("while", "for")
            exceptions += kind in ("try", "except", "finally", "raise")
            functions += kind == "def"
            returns += kind == "return"
            nested_returns += kind == "return" and any(nodes[j][0] in ("if", "elif", "else") for _, j in suites)
            if clean.rstrip().endswith(":"):
                suites.append((indent, len(nodes) - 1))
                depth = max(depth, len(suites))
        swallowed = sum(kind == "pass" and parent >= 0 and nodes[parent][0] == "except" for kind, parent in nodes)
        row.update(
            statements=len(nodes),
            tokens_per_line=n / len(lines),
            branch_density=branches / len(lines),
            loop_density=loops / len(lines),
            return_density=returns / len(lines),
            call_density=calls / len(lines),
            comment_density=stats["comments"] / len(lines),
            docstring_density=stats["docstrings"] / len(lines),
            empty_handlers=swallowed,
            branches=branches,
            loops=loops,
            exceptions=exceptions,
            returns=returns,
            functions=functions,
            nested_returns=nested_returns,
            depth=depth,
            identifiers=len(names),
            underscores=text.count("_"),
        )
    return row


def linear(row: dict[str, float], bias: float, weights: dict[str, float]) -> float:
    return bias + sum(row[key] * value for key, value in weights.items())
