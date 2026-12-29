"""Rebuild the temperature profile from the Go check with Matplotlib.

From the repository root:
    go run ./docs/report/check | python3 docs/report/check/plot_wire.py
"""

import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

for line in sys.stdin:
    if line.startswith("x_mm,"):
        break
rows = [list(map(float, line.split())) for line in sys.stdin if line[:1].isdigit()]
x, exact, control, model = zip(*rows)
if list(x) != list(range(40)):
    raise ValueError("Expected the complete 40-cell wire profile")

fig, ax = plt.subplots(figsize=(9, 4.2), layout="constrained")
ax.plot(x, exact, color="#193953", lw=2.2, label="Аналитическое решение")
ax.plot(x, control, color="#193953", ls="none", marker="o", markersize=5,
        markerfacecolor="white", markevery=3, label="Постоянные коэффициенты")
ax.plot(x, model, color="#b34220", lw=2.4, linestyle="--", label="Симулятор")
ax.set(xlim=(-0.4, 39.4), ylim=(71, 101), xticks=[0, 5, 10, 15, 20, 25, 30, 35, 39],
       yticks=[72, 76, 80, 84, 88, 92, 96, 100])
ax.set_xlabel("Расстояние от центра первой ячейки, мм", fontsize=12)
ax.set_ylabel("Температура, °C", fontsize=12)
ax.set_axisbelow(True)
ax.grid(color="#dde2e7", lw=0.8)
ax.spines[["top", "right"]].set_visible(False)
ax.legend(frameon=False, loc="upper right", fontsize=11)
fig.savefig(Path(__file__).resolve().parents[1] / "src/wire-profile.png", dpi=180)
