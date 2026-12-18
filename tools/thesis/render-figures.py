from pathlib import Path
import csv
import json
import math

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection, PatchCollection
from matplotlib.lines import Line2D
from matplotlib.patches import Polygon as MplPolygon, Patch
import numpy as np

ROOT = Path(r'C:\workspace\beibu-gulf-project')
ART = ROOT / 'thesis-defense' / 'artifacts'
FIG = ROOT / 'thesis-defense' / 'figures'
FIG.mkdir(parents=True, exist_ok=True)
plt.rcParams['font.sans-serif'] = ['Microsoft YaHei', 'SimSun', 'Arial Unicode MS', 'DejaVu Sans']
plt.rcParams['axes.unicode_minus'] = False
plt.rcParams['figure.facecolor'] = 'white'
plt.rcParams['savefig.facecolor'] = 'white'


def load_json(name):
    return json.loads((ART / name).read_text(encoding='utf-8'))


def save(fig, name):
    fig.savefig(FIG / name, dpi=300, bbox_inches='tight')
    plt.close(fig)
    print(name)


def iter_lines(geometry):
    typ = geometry['type']
    coords = geometry['coordinates']
    if typ == 'LineString':
        yield coords
    elif typ == 'MultiLineString':
        yield from coords


def iter_polygons(geometry):
    typ = geometry['type']
    coords = geometry['coordinates']
    if typ == 'Polygon':
        yield coords
    elif typ == 'MultiPolygon':
        yield from coords


cells = load_json('spatial-cells.geojson')['features']
base = load_json('spatial-basemap.geojson')['features']
ports = load_json('ports.json')
clusters = load_json('spatial-clusters.json')['clusters']
props = [f['properties'] for f in cells]
lons = np.array([p['lon'] if 'lon' in p else f['geometry']['coordinates'][0] for p, f in zip(props, cells)])
lats = np.array([p['lat'] if 'lat' in p else f['geometry']['coordinates'][1] for p, f in zip(props, cells)])
# GeoJSON properties只保留评分，坐标从Point几何读取。
lons = np.array([f['geometry']['coordinates'][0] for f in cells])
lats = np.array([f['geometry']['coordinates'][1] for f in cells])
score5 = np.array([p['score5'] for p in props])
score8 = np.array([p['score8'] for p in props])
EXTENT = (107.62, 109.58, 20.90, 22.30)


def draw_base(ax, legend=False):
    patches = []
    road_lines, rail_lines, canal_lines = [], [], []
    for f in base:
        layer = f['properties']['layer']
        if layer == 'admin_boundary':
            for poly in iter_polygons(f['geometry']):
                if poly and poly[0]:
                    patches.append(MplPolygon(poly[0], closed=True))
        elif layer == 'roads':
            road_lines.extend(iter_lines(f['geometry']))
        elif layer == 'railways':
            rail_lines.extend(iter_lines(f['geometry']))
        elif layer == 'canal':
            canal_lines.extend(iter_lines(f['geometry']))
    ax.add_collection(PatchCollection(patches, facecolor='#F4F3EE', edgecolor='#A8A8A0', linewidth=0.25, zorder=0))
    ax.add_collection(LineCollection(road_lines, colors='#C9C9C9', linewidths=0.12, zorder=1))
    ax.add_collection(LineCollection(rail_lines, colors='#999999', linewidths=0.35, linestyles='dashed', zorder=2))
    ax.add_collection(LineCollection(canal_lines, colors='#2676B8', linewidths=1.1, zorder=4))
    for port in ports:
        ax.scatter(port['lon'], port['lat'], marker='*', s=85, c='#17202A', edgecolors='white', linewidths=0.4, zorder=8)
        ax.annotate(port['name'], (port['lon'], port['lat']), xytext=(4, 4), textcoords='offset points', fontsize=8, weight='bold', zorder=9)
    ax.set_xlim(EXTENT[0], EXTENT[1])
    ax.set_ylim(EXTENT[2], EXTENT[3])
    ax.set_aspect(1 / math.cos(math.radians(21.6)))
    ax.set_xlabel('经度/°')
    ax.set_ylabel('纬度/°')
    ax.tick_params(labelsize=8)
    ax.annotate('N', xy=(0.965, 0.94), xytext=(0.965, 0.82), xycoords='axes fraction', ha='center', fontsize=10,
                arrowprops=dict(arrowstyle='-|>', color='black', lw=1.0))
    lat0, lon0 = 21.00, 107.72
    length = 50 / (111.32 * math.cos(math.radians(lat0)))
    ax.plot([lon0, lon0 + length], [lat0, lat0], color='black', lw=1.4, zorder=10)
    ax.text(lon0 + length / 2, lat0 + 0.018, '50 km', ha='center', fontsize=8)
    if legend:
        ax.legend(handles=[
            Line2D([0], [0], color='#2676B8', lw=1.2, label='平陆运河'),
            Line2D([0], [0], color='#999999', lw=0.6, ls='--', label='铁路'),
            Line2D([0], [0], color='#C9C9C9', lw=0.5, label='道路'),
            Line2D([0], [0], marker='*', color='w', markerfacecolor='#17202A', markersize=10, label='港口代表点'),
        ], loc='upper left', fontsize=8, framealpha=0.92)


# 1. 5 m 适宜性五级分布
fig, ax = plt.subplots(figsize=(8.2, 8.0))
draw_base(ax, legend=True)
class5 = np.array([p['class5'] for p in props])
colors = ['#D9EF8B', '#A6D96A', '#66BD63', '#1A9850', '#006837']
for k in range(1, 6):
    mask = class5 == k
    ax.scatter(lons[mask], lats[mask], s=13, marker='s', c=colors[k - 1], alpha=0.82, linewidths=0, zorder=3)
ax.set_title('5 m 水位情景下临港产业扩展空间适宜性（五分位）', fontsize=13)
ax.legend(handles=[Patch(facecolor=colors[i], label=f'{i + 1}级') for i in range(5)] +
          [Line2D([0], [0], color='#2676B8', lw=1.2, label='平陆运河'),
           Line2D([0], [0], marker='*', color='w', markerfacecolor='#17202A', markersize=10, label='港口代表点')],
          loc='upper left', fontsize=8, ncol=2, framealpha=0.92)
ax.text(0.01, 0.01, '格网为候选点，不等同于可建设用地；底图与格网均转换为WGS84经纬度。', transform=ax.transAxes, fontsize=8,
        bbox=dict(facecolor='white', alpha=0.85, edgecolor='none'))
fig.tight_layout()
save(fig, 'fig-spatial-suitability-5m.png')

# 2. LISA 与主要HH集聚区
lisa = np.array([p['lisa'] for p in props])
fig, ax = plt.subplots(figsize=(8.2, 8.0))
draw_base(ax)
for cat, color, label in [('NS', '#D7D7D7', '不显著'), ('LL', '#74A9CF', '低—低'), ('HL', '#FDBB84', '高—低'), ('LH', '#C51B7D', '低—高'), ('HH', '#D7301F', '高—高')]:
    mask = lisa == cat
    ax.scatter(lons[mask], lats[mask], s=15 if cat == 'HH' else 8, marker='s', c=color, alpha=0.9 if cat != 'NS' else 0.45, linewidths=0, zorder=5 if cat == 'HH' else 3)
major = [c for c in clusters if c['cellCount'] >= 5]
for c in major:
    ax.text(c['lon'], c['lat'], c['clusterId'], fontsize=7, ha='center', va='center', color='black', zorder=10,
            bbox=dict(boxstyle='round,pad=0.12', facecolor='white', alpha=0.82, edgecolor='#777777', linewidth=0.3))
ax.set_title('局部空间自相关与主要高—高集聚区', fontsize=13)
ax.legend(handles=[Patch(facecolor=c, label=l) for _, c, l in [('NS', '#D7D7D7', '不显著'), ('LL', '#74A9CF', '低—低'), ('HL', '#FDBB84', '高—低'), ('LH', '#C51B7D', '低—高'), ('HH', '#D7301F', '高—高')]],
          loc='upper left', fontsize=8, ncol=2, framealpha=0.92)
ax.text(0.01, 0.01, 'KNN(k=8)，999次共享确定性置换；标注为≥5格的集聚区编号。', transform=ax.transAxes, fontsize=8,
        bbox=dict(facecolor='white', alpha=0.85, edgecolor='none'))
fig.tight_layout()
save(fig, 'fig-lisa-clusters.png')

# 3. 高适宜格在5 m→8 m下的保留、退出与新增
high5 = np.array([p['high20_5'] for p in props], dtype=bool)
high8 = np.array([p['high20_8'] for p in props], dtype=bool)
fig, ax = plt.subplots(figsize=(8.2, 8.0))
draw_base(ax)
ax.scatter(lons, lats, s=5, marker='s', c='#E5E5E5', linewidths=0, zorder=2)
for mask, color, label, size in [
    (high5 & high8, '#1A9850', '保留', 15),
    (high5 & ~high8, '#D7301F', '退出', 19),
    (~high5 & high8, '#2166AC', '新增', 19),
]:
    ax.scatter(lons[mask], lats[mask], s=size, marker='s', c=color, alpha=0.9, linewidths=0, zorder=5)
ax.set_title('最高20%格网在5 m→8 m水位变化下的组成变化', fontsize=13)
ax.legend(handles=[Patch(facecolor=c, label=f'{l}（{int(m.sum())}格）') for m, c, l in [
    (high5 & high8, '#1A9850', '保留'), (high5 & ~high8, '#D7301F', '退出'), (~high5 & high8, '#2166AC', '新增')]],
    loc='upper left', fontsize=9, framealpha=0.92)
ax.text(0.01, 0.01, '两个水位均在同一1384格全集内分别取最高20%，比较集合组成而非沿用固定分数截点。', transform=ax.transAxes, fontsize=8,
        bbox=dict(facecolor='white', alpha=0.85, edgecolor='none'))
fig.tight_layout()
save(fig, 'fig-high20-change-5m-8m.png')

# 4. 单因素扰动Top50替换率
sens = load_json('sensitivity.json')['results']
ofat = [r for r in sens if r.get('perturbation') == 'ofat']
label_map = {
    'weight:inundationx0.5': '浸没权重×0.5', 'weight:inundationx1.5': '浸没权重×1.5',
    'weight:terrainx0.5': '地形权重×0.5', 'weight:terrainx1.5': '地形权重×1.5',
    'weight:landx0.5': '土地权重×0.5', 'weight:landx1.5': '土地权重×1.5',
    'weight:accessx0.5': '交通权重×0.5', 'weight:accessx1.5': '交通权重×1.5',
    'weight:demandx0.5': '需求权重×0.5', 'weight:demandx1.5': '需求权重×1.5',
    'threshold:inundLowMx0.5': '浸没低阈值×0.5', 'threshold:inundLowMx1.5': '浸没低阈值×1.5',
    'threshold:inundHighMx0.5': '浸没高阈值×0.5', 'threshold:inundHighMx1.5': '浸没高阈值×1.5',
    'threshold:slopeBestDegx0.5': '最佳坡度×0.5', 'threshold:slopeBestDegx1.5': '最佳坡度×1.5',
    'threshold:slopeWorstDegx0.5': '最差坡度×0.5', 'threshold:slopeWorstDegx1.5': '最差坡度×1.5',
    'threshold:portScaleMx0.5': '港口尺度×0.5', 'threshold:portScaleMx1.5': '港口尺度×1.5',
    'threshold:roadScaleMx0.5': '道路尺度×0.5', 'threshold:roadScaleMx1.5': '道路尺度×1.5',
}
ofat.sort(key=lambda r: r['replacementRate50'])
fig, ax = plt.subplots(figsize=(8.2, 7.2))
y = np.arange(len(ofat))
vals = [r['replacementRate50'] * 100 for r in ofat]
ax.barh(y, vals, color=['#D7301F' if v >= 40 else '#4575B4' for v in vals], alpha=0.88)
ax.set_yticks(y, [label_map.get(r['label'], r['label']) for r in ofat], fontsize=8)
ax.set_xlabel('Top50替换率/%')
ax.set_xlim(0, 60)
ax.grid(axis='x', alpha=0.25)
for i, v in enumerate(vals):
    ax.text(v + 0.7, i, f'{v:.0f}%', va='center', fontsize=8)
ax.set_title('固定全集内单因素扰动的Top50组成敏感性')
fig.tight_layout()
save(fig, 'fig-sensitivity-top50.png')

# 5. 水位—排序/Top50曲面
surface = load_json('level-surface.json')
scenario_names = {'ahp': 'AHP基准', 'inund_x050': '浸没权重×0.5', 'inund_x150': '浸没权重×1.5', 'demand_x050': '需求权重×0.5', 'demand_x150': '需求权重×1.5'}
fig, axes = plt.subplots(2, 1, figsize=(8.2, 7.0), sharex=True)
for sid, name in scenario_names.items():
    rows = sorted([r for r in surface['surface'] if r['scenario'] == sid and r['level'] <= 12], key=lambda r: r['level'])
    axes[0].plot([r['level'] for r in rows], [r['spearman'] for r in rows], lw=1.2, label=name)
    axes[1].plot([r['level'] for r in rows], [r['replacementRate50'] * 100 for r in rows], lw=1.2, label=name)
for ax in axes:
    for level in (5, 8):
        ax.axvline(level, color='#666666', lw=0.7, ls='--')
    ax.grid(alpha=0.25)
axes[0].set_ylabel('与5 m AHP基准的Spearman ρ')
axes[1].set_ylabel('Top50替换率/%')
axes[1].set_xlabel('水位/m')
axes[0].legend(fontsize=8, ncol=2)
axes[0].set_title('0—12 m水位变化下的排序与候选组成响应')
fig.tight_layout()
save(fig, 'fig-level-surface-new.png')

# 6. AHP与熵权对照
entropy = next(r for r in sens if r['label'] == 'entropy:vs-ahp')
factors = [('inundation', '浸没安全'), ('terrain', '地形施工'), ('land', '土地适宜'), ('access', '交通可达'), ('demand', '需求引力')]
ahp = surface['ahpWeights']
ent = entropy['entropyWeights']
x = np.arange(len(factors))
fig, ax = plt.subplots(figsize=(8.2, 4.4))
ax.bar(x - 0.18, [ahp[k] * 100 for k, _ in factors], width=0.36, label='AHP', color='#4575B4')
ax.bar(x + 0.18, [ent[k] * 100 for k, _ in factors], width=0.36, label='熵权', color='#F46D43')
ax.set_xticks(x, [n for _, n in factors])
ax.set_ylabel('权重/%')
ax.set_ylim(0, 50)
ax.grid(axis='y', alpha=0.25)
ax.legend()
ax.set_title('同一归一化子分矩阵上的AHP—熵权对照')
ax.text(0.01, -0.25, f"对照结果：Spearman ρ={entropy['spearman']:.4f}；Top50替换率={entropy['replacementRate50'] * 100:.0f}%；高20%替换率={entropy['high20ReplacementRate'] * 100:.2f}%。", transform=ax.transAxes, fontsize=9)
fig.tight_layout()
save(fig, 'fig-entropy-ahp.png')

# 7. 预测回测精度与区间覆盖
backtests = load_json('forecast-backtest.json')
labels = [f"{r['portName'].replace('港', '')}{'货' if r['indicator'] == 'cargo' else '箱'}" for r in backtests]
mapes, picps = [], []
for r in backtests:
    selected = r['selectedModel']
    mc = r['modelComparison'][selected]
    mapes.append(mc['overall_mape'])
    picps.append(r['overallPicp'] * 100)
fig, axes = plt.subplots(2, 1, figsize=(8.2, 6.4), sharex=True)
colors = ['#4575B4' if r['selectedModel'] == 'linear' else '#1A9850' for r in backtests]
axes[0].bar(labels, mapes, color=colors)
for i, v in enumerate(mapes):
    axes[0].text(i, v + 0.25, f'{v:.2f}%', ha='center', fontsize=8)
axes[0].set_ylabel('全步长平均MAPE/%')
axes[0].grid(axis='y', alpha=0.25)
axes[0].legend(handles=[Patch(facecolor='#4575B4', label='线性胜者'), Patch(facecolor='#1A9850', label='组合胜者')], fontsize=8)
axes[1].bar(labels, picps, color='#74A9CF')
axes[1].axhspan(70, 90, color='#A6D96A', alpha=0.22, label='目标带70%—90%')
for i, v in enumerate(picps):
    axes[1].text(i, v + 1.3, f'{v:.2f}%', ha='center', fontsize=8)
axes[1].set_ylabel('PICP/%')
axes[1].set_ylim(0, 100)
axes[1].grid(axis='y', alpha=0.25)
axes[1].legend(fontsize=8)
axes[0].set_title('修正时间因果后的滚动回测结果')
fig.tight_layout()
save(fig, 'fig-forecast-backtest.png')

# 8. 年度需求与条件产能路径
cap = load_json('capacity-analysis.json')
scenario_cn = {'baseline': '无运河基线', 'design': '保守运河情景', 'median': '基准运河情景', 'induced': '诱增运河情景'}
path_cn = {'frozen_2025': '2025能力冻结', 'expansion_2030': '2030扩能目标路径', 'planning_envelope_2035': '2035规划量级压力线'}
fig, axes = plt.subplots(2, 1, figsize=(8.6, 8.0))
for sid in ['baseline', 'design', 'median', 'induced']:
    rows = sorted([r for r in cap['annual'] if r['indicator'] == 'cargo' and r['scenario'] == sid], key=lambda r: r['year'])
    axes[0].plot([r['year'] for r in rows], [r['value'] / 10000 for r in rows], marker='o', ms=3, lw=1.3, label=scenario_cn[sid])
for path in cap['capacityPaths']:
    rows = sorted([r for r in cap['comparison'] if r['indicator'] == 'cargo' and r['scenario'] == 'baseline' and r['capacityPath'] == path['id']], key=lambda r: r['year'])
    axes[0].plot([2025] + [r['year'] for r in rows], [path['anchors']['cargo'][0][1] / 10000] + [r['capacity'] / 10000 for r in rows], ls='--', lw=1.1, label=path_cn[path['id']])
rows = sorted([r for r in cap['annual'] if r['indicator'] == 'container'], key=lambda r: r['year'])
axes[1].plot([r['year'] for r in rows], [r['value'] / 10000 for r in rows], marker='o', ms=3, color='#4575B4', label='集装箱需求预测')
for path in cap['capacityPaths']:
    rows = sorted([r for r in cap['comparison'] if r['indicator'] == 'container' and r['capacityPath'] == path['id']], key=lambda r: r['year'])
    axes[1].plot([2025] + [r['year'] for r in rows], [path['anchors']['container'][0][1] / 10000] + [r['capacity'] / 10000 for r in rows], ls='--', lw=1.1, label=path_cn[path['id']])
axes[0].scatter([2025], [cap['observed']['cargo']['value'] / 10000], color='black', zorder=6, label='2025实际')
axes[1].scatter([2025], [cap['observed']['container']['value'] / 10000], color='black', zorder=6, label='2025实际')
axes[0].set_ylabel('货物吞吐量/亿吨')
axes[1].set_ylabel('集装箱吞吐量/万TEU')
axes[1].set_xlabel('年份')
for ax in axes:
    ax.set_xlim(2025, 2035)
    ax.set_xticks(range(2025, 2036, 2))
    ax.grid(alpha=0.25)
    ax.legend(fontsize=8, ncol=2)
axes[0].set_title('三港域整体年度需求与条件能力路径')
fig.tight_layout()
save(fig, 'fig-forecast-capacity.png')
