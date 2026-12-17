#!/usr/bin/env python3
"""
Deterministic 100% fictional dataset & Apache Parquet lakehouse generator
for NovaPulse BI (星澜经营驾驶舱).

Produces:
  - apps/web/public/showcase-data/ads/*.parquet
  - apps/web/public/showcase-data/dwd/active_rows.parquet
  - apps/web/public/showcase-data/manifest.json
  - apps/web/public/showcase-data/directory.json

Usage:
  uv run --with pyarrow --with duckdb python3 scripts/generate-showcase-data.py
"""

from __future__ import annotations

import hashlib
import json
import random
import urllib.parse
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

SEED = 20261217
DATA_VERSION = "2026.12.17-showcase.1"
PUBLISHED_AT = "2026-12-17T11:00:00.000Z"
REFERENCE_DATE = date(2026, 12, 17)
MONTHS = [f"2026-{m:02d}" for m in range(1, 13)]

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = REPO_ROOT / "apps" / "web" / "public" / "showcase-data"
TAXONOMY_PATH = REPO_ROOT / "domains" / "novapulse" / "contracts" / "domain-taxonomy.json"

# ---------------------------------------------------------------------------
# Fictional Organization Hierarchy (6 L1 Business Units + 12 L2 Teams)
# ---------------------------------------------------------------------------
ROOT_ORG_ID = "DEPT_ROOT"
ROOT_ORG_NAME = "星澜数智科技"

L1_DEPTS = [
    {
        "key": "east_delivery",
        "id": "DEPT_EAST_DELIVERY",
        "name_zh": "华东交付部",
        "name_en": "East China Delivery",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "上海",
        "weight": 1.35,
    },
    {
        "key": "south_solutions",
        "id": "DEPT_SOUTH_SOLUTIONS",
        "name_zh": "华南方案部",
        "name_en": "South China Solutions",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "深圳",
        "weight": 1.15,
    },
    {
        "key": "north_gov",
        "id": "DEPT_NORTH_GOV",
        "name_zh": "华北政务部",
        "name_en": "North China Public Sector",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "北京",
        "weight": 1.10,
    },
    {
        "key": "southwest_ind",
        "id": "DEPT_SOUTHWEST_IND",
        "name_zh": "西南行业部",
        "name_en": "Southwest Industry",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "成都",
        "weight": 0.90,
    },
    {
        "key": "product_rd",
        "id": "DEPT_PRODUCT_RD",
        "name_zh": "产品研发部",
        "name_en": "Product & R&D",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "杭州",
        "weight": 0.85,
    },
    {
        "key": "finance_ops",
        "id": "DEPT_FINANCE_OPS",
        "name_zh": "经营财务部",
        "name_en": "Finance & Operations",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "上海",
        "weight": 0.65,
    },
]

L2_TEAMS = [
    {"key": "east_finance_team", "id": "DEPT_EAST_FINANCE", "l1_key": "east_delivery", "name_zh": "华东金融交付组", "name_en": "East Finance Delivery", "city": "上海"},
    {"key": "east_mfg_team", "id": "DEPT_EAST_MFG", "l1_key": "east_delivery", "name_zh": "华东制造交付组", "name_en": "East Mfg Delivery", "city": "苏州"},
    {"key": "south_energy_team", "id": "DEPT_SOUTH_ENERGY", "l1_key": "south_solutions", "name_zh": "华南能源方案组", "name_en": "South Energy Solutions", "city": "深圳"},
    {"key": "south_retail_team", "id": "DEPT_SOUTH_RETAIL", "l1_key": "south_solutions", "name_zh": "华南零售方案组", "name_en": "South Retail Solutions", "city": "广州"},
    {"key": "north_digital_gov", "id": "DEPT_NORTH_DIGIGOV", "l1_key": "north_gov", "name_zh": "华北智慧政务组", "name_en": "North Smart Gov", "city": "北京"},
    {"key": "north_soe_team", "id": "DEPT_NORTH_SOE", "l1_key": "north_gov", "name_zh": "华北央企服务组", "name_en": "North Enterprise Services", "city": "天津"},
    {"key": "sw_smart_mfg", "id": "DEPT_SW_MFG", "l1_key": "southwest_ind", "name_zh": "西南智造行业组", "name_en": "SW Smart Mfg", "city": "成都"},
    {"key": "sw_healthcare", "id": "DEPT_SW_HEALTH", "l1_key": "southwest_ind", "name_zh": "西南医疗行业组", "name_en": "SW Healthcare", "city": "重庆"},
    {"key": "rd_platform_core", "id": "DEPT_RD_PLATFORM", "l1_key": "product_rd", "name_zh": "核心平台研发组", "name_en": "Core Platform R&D", "city": "杭州"},
    {"key": "rd_data_intel", "id": "DEPT_RD_DATA", "l1_key": "product_rd", "name_zh": "数据智能研发组", "name_en": "Data Intelligence R&D", "city": "南京"},
    {"key": "fin_fpna_team", "id": "DEPT_FIN_FPNA", "l1_key": "finance_ops", "name_zh": "财经运营分析组", "name_en": "FP&A Operations", "city": "上海"},
    {"key": "fin_compliance", "id": "DEPT_FIN_COMPLIANCE", "l1_key": "finance_ops", "name_zh": "商业合规核算组", "name_en": "Commercial Compliance", "city": "上海"},
]

L1_BY_KEY = {d["key"]: d for d in L1_DEPTS}
L2_BY_KEY = {t["key"]: t for t in L2_TEAMS}

# ---------------------------------------------------------------------------
# 24 Fictional Bilingual Employees (First 5 = Interactive Showcase Personas)
# ---------------------------------------------------------------------------
AVATAR_PALETTES = [
    ("#0F172A", "#38BDF8"),
    ("#1E293B", "#34D399"),
    ("#172554", "#60A5FA"),
    ("#312E81", "#A78BFA"),
    ("#064E3B", "#2DD4BF"),
    ("#3B0764", "#E879F9"),
    ("#431407", "#FB923C"),
    ("#1E1B4B", "#818CF8"),
]


def make_monogram_svg_data_uri(initials: str, bg: str, accent: str) -> str:
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">'
        f'<rect width="72" height="72" rx="18" fill="{bg}"/>'
        f'<circle cx="58" cy="14" r="18" fill="{accent}" fill-opacity="0.18"/>'
        f'<circle cx="14" cy="60" r="14" fill="{accent}" fill-opacity="0.14"/>'
        f'<text x="36" y="42" text-anchor="middle" font-family="Inter,system-ui,sans-serif" '
        f'font-size="23" font-weight="600" fill="#F8FAFC" letter-spacing="0.5">{initials}</text>'
        f"</svg>"
    )
    return "data:image/svg+xml;utf8," + urllib.parse.quote(svg, safe="")


EMPLOYEES = [
    # 5 Interactive Personas
    {"id": "np_u01", "name_zh": "林致远", "name_en": "Zhiyuan Lin", "email": "zhiyuan.lin@novapulse.demo", "title_zh": "超级管理员 · 经营分析总监", "title_en": "SuperAdmin · VP of BI", "l2": "rd_platform_core", "is_manager": True, "is_pm": False, "persona_role": "platform_admin"},
    {"id": "np_u02", "name_zh": "苏明月", "name_en": "Mingyue Su", "email": "mingyue.su@novapulse.demo", "title_zh": "华东大区总监", "title_en": "East China Regional Director", "l2": "east_finance_team", "is_manager": True, "is_pm": False, "persona_role": "role_east_director"},
    {"id": "np_u03", "name_zh": "陈景行", "name_en": "Jingxing Chen", "email": "jingxing.chen@novapulse.demo", "title_zh": "高级项目交付经理", "title_en": "Senior Delivery Manager", "l2": "south_energy_team", "is_manager": False, "is_pm": True, "persona_role": "role_project_manager"},
    {"id": "np_u04", "name_zh": "周安宁", "name_en": "Anning Zhou", "email": "anning.zhou@novapulse.demo", "title_zh": "高级财务分析师", "title_en": "Senior Finance Analyst", "l2": "fin_fpna_team", "is_manager": False, "is_pm": False, "persona_role": "role_finance_analyst"},
    {"id": "np_u05", "name_zh": "顾晓禾", "name_en": "Xiaohe Gu", "email": "xiaohe.gu@novapulse.demo", "title_zh": "行业运营专员（受限访客）", "title_en": "Operations Specialist (Viewer)", "l2": "sw_smart_mfg", "is_manager": False, "is_pm": False, "persona_role": "role_restricted_viewer"},
    # 19 Additional Fictional Team Members across all 6 departments
    {"id": "np_u06", "name_zh": "沈知行", "name_en": "Zhixing Shen", "email": "zhixing.shen@novapulse.demo", "title_zh": "华东大客户经理", "title_en": "East Key Account Manager", "l2": "east_finance_team", "is_manager": True, "is_pm": False},
    {"id": "np_u07", "name_zh": "许清扬", "name_en": "Qingyang Xu", "email": "qingyang.xu@novapulse.demo", "title_zh": "华东制造交付经理", "title_en": "East Mfg Delivery Lead", "l2": "east_mfg_team", "is_manager": False, "is_pm": True},
    {"id": "np_u08", "name_zh": "陆星河", "name_en": "Xinghe Lu", "email": "xinghe.lu@novapulse.demo", "title_zh": "制造行业客户总监", "title_en": "Manufacturing Account Director", "l2": "east_mfg_team", "is_manager": True, "is_pm": False},
    {"id": "np_u09", "name_zh": "江晚晴", "name_en": "Wanqing Jiang", "email": "wanqing.jiang@novapulse.demo", "title_zh": "华南方案架构总监", "title_en": "South Solutions Director", "l2": "south_energy_team", "is_manager": True, "is_pm": False},
    {"id": "np_u10", "name_zh": "宋泊言", "name_en": "Boyan Song", "email": "boyan.song@novapulse.demo", "title_zh": "零售行业客户经理", "title_en": "Retail Account Manager", "l2": "south_retail_team", "is_manager": True, "is_pm": False},
    {"id": "np_u11", "name_zh": "何沐辰", "name_en": "Muchen He", "email": "muchen.he@novapulse.demo", "title_zh": "零售交付项目经理", "title_en": "Retail Project Manager", "l2": "south_retail_team", "is_manager": False, "is_pm": True},
    {"id": "np_u12", "name_zh": "唐砚书", "name_en": "Yanshu Tang", "email": "yanshu.tang@novapulse.demo", "title_zh": "华北政务业务总监", "title_en": "North Public Sector Director", "l2": "north_digital_gov", "is_manager": True, "is_pm": False},
    {"id": "np_u13", "name_zh": "韩思齐", "name_en": "Siqi Han", "email": "siqi.han@novapulse.demo", "title_zh": "政务交付项目经理", "title_en": "Public Sector PM", "l2": "north_digital_gov", "is_manager": False, "is_pm": True},
    {"id": "np_u14", "name_zh": "裴书瑶", "name_en": "Shuyao Pei", "email": "shuyao.pei@novapulse.demo", "title_zh": "央企大客户经理", "title_en": "Enterprise Account Manager", "l2": "north_soe_team", "is_manager": True, "is_pm": False},
    {"id": "np_u15", "name_zh": "秦川柏", "name_en": "Chuanbai Qin", "email": "chuanbai.qin@novapulse.demo", "title_zh": "央企交付项目经理", "title_en": "Enterprise Delivery PM", "l2": "north_soe_team", "is_manager": False, "is_pm": True},
    {"id": "np_u16", "name_zh": "梁语棠", "name_en": "Yutang Liang", "email": "yutang.liang@novapulse.demo", "title_zh": "西南行业客户总监", "title_en": "SW Industry Account Director", "l2": "sw_smart_mfg", "is_manager": True, "is_pm": False},
    {"id": "np_u17", "name_zh": "谢闻舟", "name_en": "Wenzhou Xie", "email": "wenzhou.xie@novapulse.demo", "title_zh": "西南智造项目经理", "title_en": "SW Smart Mfg PM", "l2": "sw_smart_mfg", "is_manager": False, "is_pm": True},
    {"id": "np_u18", "name_zh": "温若汐", "name_en": "Ruoxi Wen", "email": "ruoxi.wen@novapulse.demo", "title_zh": "医疗行业客户经理", "title_en": "Healthcare Account Manager", "l2": "sw_healthcare", "is_manager": True, "is_pm": False},
    {"id": "np_u19", "name_zh": "孟长青", "name_en": "Changqing Meng", "email": "changqing.meng@novapulse.demo", "title_zh": "医疗交付项目经理", "title_en": "Healthcare Delivery PM", "l2": "sw_healthcare", "is_manager": False, "is_pm": True},
    {"id": "np_u20", "name_zh": "叶云深", "name_en": "Yunshen Ye", "email": "yunshen.ye@novapulse.demo", "title_zh": "平台架构首席工程师", "title_en": "Principal Platform Architect", "l2": "rd_platform_core", "is_manager": False, "is_pm": True},
    {"id": "np_u21", "name_zh": "程景澄", "name_en": "Jingcheng Cheng", "email": "jingcheng.cheng@novapulse.demo", "title_zh": "数据智能研发经理", "title_en": "Data Intelligence R&D Lead", "l2": "rd_data_intel", "is_manager": True, "is_pm": True},
    {"id": "np_u22", "name_zh": "方知微", "name_en": "Zhiwei Fang", "email": "zhiwei.fang@novapulse.demo", "title_zh": "资深预算评审专员", "title_en": "Budget Review Specialist", "l2": "fin_fpna_team", "is_manager": False, "is_pm": False},
    {"id": "np_u23", "name_zh": "傅嘉禾", "name_en": "Jiahe Fu", "email": "jiahe.fu@novapulse.demo", "title_zh": "商业合规经理", "title_en": "Commercial Compliance Manager", "l2": "fin_compliance", "is_manager": True, "is_pm": False},
    {"id": "np_u24", "name_zh": "杜临风", "name_en": "Linfeng Du", "email": "linfeng.du@novapulse.demo", "title_zh": "财务核算项目经理", "title_en": "Finance Operations PM", "l2": "fin_compliance", "is_manager": False, "is_pm": True},
]

# ---------------------------------------------------------------------------
# 18 Fictional Enterprise Clients
# ---------------------------------------------------------------------------
CLIENTS = [
    {"name": "沧澜智造集团", "industry": "智能制造", "l1": "east_delivery", "city": "上海"},
    {"name": "青岚半导体科技", "industry": "集成电路", "l1": "east_delivery", "city": "苏州"},
    {"name": "磐石金融科技", "industry": "金融服务", "l1": "east_delivery", "city": "上海"},
    {"name": "瀚海国际航运", "industry": "航运物流", "l1": "east_delivery", "city": "宁波"},
    {"name": "星禾新能源股份", "industry": "清洁能源", "l1": "south_solutions", "city": "深圳"},
    {"name": "瑞泽新零售控股", "industry": "连锁零售", "l1": "south_solutions", "city": "广州"},
    {"name": "启明智慧物流", "industry": "现代物流", "l1": "south_solutions", "city": "深圳"},
    {"name": "霁风光电系统", "industry": "光伏储能", "l1": "south_solutions", "city": "佛山"},
    {"name": "华枢数字政务中心", "industry": "智慧政务", "l1": "north_gov", "city": "北京"},
    {"name": "北辰城市轨道集团", "industry": "公共交通", "l1": "north_gov", "city": "北京"},
    {"name": "中纬电力调度研究院", "industry": "能源央企", "l1": "north_gov", "city": "天津"},
    {"name": "景曜新材料研究院", "industry": "化工新材", "l1": "north_gov", "city": "北京"},
    {"name": "明澜新能源汽车", "industry": "汽车制造", "l1": "southwest_ind", "city": "重庆"},
    {"name": "辰光智慧医疗集团", "industry": "医疗健康", "l1": "southwest_ind", "city": "成都"},
    {"name": "澄川生态环保科技", "industry": "环保水务", "l1": "southwest_ind", "city": "成都"},
    {"name": "海岳云数科技", "industry": "云计算", "l1": "product_rd", "city": "杭州"},
    {"name": "天衡精密仪器", "industry": "高端装备", "l1": "product_rd", "city": "南京"},
    {"name": "嘉禾数字农业控股", "industry": "数字农业", "l1": "finance_ops", "city": "上海"},
]

PROJECT_TEMPLATES = [
    "全域数据中台建设",
    "经营驾驶舱与预算分析",
    "智能排产与物联网监控",
    "供应链协同与库存预测",
    "多云可观测性升级",
    "数智化财务共享平台",
    "客户资产全生命周期管理",
    "AI 辅助决策与知识引擎",
    "核心交易链路性能优化",
    "工业质检视觉分析平台",
    "绿色能源碳排核算系统",
    "智慧园区统一运维中心",
]

STAGES = [
    {"key": "in_progress", "code": "STAGE_IN_PROGRESS", "bucket": "in_progress", "group": "active_delivery", "zh": "执行中", "en": "In Progress", "active": True, "completed": False, "risk": False, "milestone": "核心模块联调"},
    {"key": "initial_acceptance", "code": "STAGE_INITIAL_ACCEPTANCE", "bucket": "in_progress", "group": "active_delivery", "zh": "已初验", "en": "Initial Acceptance", "active": True, "completed": False, "risk": False, "milestone": "初验评审通过"},
    {"key": "pending_final_acceptance", "code": "STAGE_PENDING_FINAL", "bucket": "in_progress", "group": "active_delivery", "zh": "待终验", "en": "Pending Final Acceptance", "active": True, "completed": False, "risk": False, "milestone": "终验材料归档"},
    {"key": "ongoing_service", "code": "STAGE_ONGOING_SERVICE", "bucket": "ongoing_service", "group": "service_maintenance", "zh": "持续服务", "en": "Ongoing Service", "active": True, "completed": False, "risk": False, "milestone": "季度巡检交付"},
    {"key": "maintenance_contract", "code": "STAGE_MAINTENANCE", "bucket": "ongoing_service", "group": "service_maintenance", "zh": "维保合同", "en": "Maintenance Contract", "active": True, "completed": False, "risk": False, "milestone": "年度运维续签"},
    {"key": "completed", "code": "STAGE_COMPLETED", "bucket": "ongoing_service", "group": "completed", "zh": "已完工", "en": "Completed", "active": False, "completed": True, "risk": False, "milestone": "终验签收结项"},
    {"key": "not_started", "code": "STAGE_NOT_STARTED", "bucket": "not_started", "group": "pre_delivery", "zh": "未启动", "en": "Not Started", "active": False, "completed": False, "risk": False, "milestone": "项目启动会筹备"},
    {"key": "no_contract_delivery", "code": "STAGE_NO_CONTRACT_DELIVERY", "bucket": "in_progress", "group": "active_delivery", "zh": "无合同交付", "en": "Early Entry Delivery", "active": True, "completed": False, "risk": True, "milestone": "提前进场交付"},
    {"key": "on_hold", "code": "STAGE_ON_HOLD", "bucket": "on_hold", "group": "at_risk_hold", "zh": "挂起", "en": "On Hold", "active": False, "completed": False, "risk": True, "milestone": "需求变更暂停"},
    {"key": "terminated", "code": "STAGE_TERMINATED", "bucket": "terminated", "group": "closed_terminated", "zh": "终止", "en": "Terminated", "active": False, "completed": True, "risk": True, "milestone": "协议终止清算"},
]

EXPENSE_TYPES = [
    ("EXP_LABOR_COST", "用工成本 / 离职补偿金", "labor", "exp_labor", "用工成本", 0.42),
    ("EXP_REIMB_DOMESTIC", "员工报销（国内）", "employee_reimb", "exp_reimb", "费用报销", 0.14),
    ("EXP_MEITUAN_DIRECT", "商旅平台直付", "direct_pay", "exp_reimb", "商旅直付", 0.08),
    ("EXP_PROJ_PROC", "项目采购 / 采购03", "project_procurement", "exp_proc", "项目采购", 0.14),
    ("EXP_OUTSOURCE_CN_Q2PLUS", "大区交付外包（Q2+）", "outsource_cn_q2plus", "exp_outsource", "技术外包", 0.12),
    ("EXP_RD_WORKHOUR", "研发工时成本", "rd_manhour", "exp_tax_amort", "研发工时", 0.06),
    ("EXP_OFFICE_AMORT", "办公摊销", "office_amort", "exp_tax_amort", "办公摊销", 0.04),
]


def org_fields(l1_key: str, l2_key: str | None = None) -> dict[str, Any]:
    l1 = L1_BY_KEY[l1_key]
    if l2_key and l2_key in L2_BY_KEY:
        l2 = L2_BY_KEY[l2_key]
        return {
            "l1_dept_id": l1["id"],
            "l1_dept_name": l1["name_zh"],
            "l2_dept_id": l2["id"],
            "l2_dept_name": l2["name_zh"],
            "owner_l2_dept_id": l2["id"],
            "owner_l2_dept_name": l2["name_zh"],
            "l3_dept_id": None,
            "l3_dept_name": None,
            "org_unit_id": l2["id"],
            "org_unit_name": l2["name_zh"],
            "org_path": f"{ROOT_ORG_NAME} / {l1['name_zh']} / {l2['name_zh']}",
            "org_path_ids": json.dumps([ROOT_ORG_ID, l1["id"], l2["id"]], ensure_ascii=False),
            "org_node_ids": json.dumps([ROOT_ORG_ID, l1["id"], l2["id"]], ensure_ascii=False),
        }
    return {
        "l1_dept_id": l1["id"],
        "l1_dept_name": l1["name_zh"],
        "l2_dept_id": None,
        "l2_dept_name": None,
        "owner_l2_dept_id": None,
        "owner_l2_dept_name": None,
        "l3_dept_id": None,
        "l3_dept_name": None,
        "org_unit_id": l1["id"],
        "org_unit_name": l1["name_zh"],
        "org_path": f"{ROOT_ORG_NAME} / {l1['name_zh']}",
        "org_path_ids": json.dumps([ROOT_ORG_ID, l1["id"]], ensure_ascii=False),
        "org_node_ids": json.dumps([ROOT_ORG_ID, l1["id"]], ensure_ascii=False),
    }


def clamp_date(y: int, m: int, d: int) -> date:
    if m == 2:
        max_d = 28
    elif m in (4, 6, 9, 11):
        max_d = 30
    else:
        max_d = 31
    dt = date(y, m, min(d, max_d))
    return min(dt, REFERENCE_DATE)


def build_directory() -> dict[str, Any]:
    departments = [
        {
            "deptId": ROOT_ORG_ID,
            "parentDeptId": None,
            "name": ROOT_ORG_NAME,
            "nameEn": "NovaPulse Technologies",
            "ancestorDeptIds": [],
            "externalProvider": "mock",
            "isDeleted": False,
            "lastEventTs": 1765965600000,
            "lastEventId": "evt_np_root",
            "unresolvedParent": False,
        }
    ]
    for l1 in L1_DEPTS:
        departments.append({
            "deptId": l1["id"],
            "parentDeptId": ROOT_ORG_ID,
            "name": l1["name_zh"],
            "nameEn": l1["name_en"],
            "ancestorDeptIds": [ROOT_ORG_ID],
            "externalProvider": "mock",
            "isDeleted": False,
            "lastEventTs": 1765965600000,
            "lastEventId": f"evt_np_{l1['key']}",
            "unresolvedParent": False,
        })
    for l2 in L2_TEAMS:
        l1 = L1_BY_KEY[l2["l1_key"]]
        departments.append({
            "deptId": l2["id"],
            "parentDeptId": l1["id"],
            "name": l2["name_zh"],
            "nameEn": l2["name_en"],
            "ancestorDeptIds": [ROOT_ORG_ID, l1["id"]],
            "externalProvider": "mock",
            "isDeleted": False,
            "lastEventTs": 1765965600000,
            "lastEventId": f"evt_np_{l2['key']}",
            "unresolvedParent": False,
        })

    users = []
    for idx, emp in enumerate(EMPLOYEES):
        l2 = L2_BY_KEY[emp["l2"]]
        l1 = L1_BY_KEY[l2["l1_key"]]
        bg, accent = AVATAR_PALETTES[idx % len(AVATAR_PALETTES)]
        parts = emp["name_en"].split()
        initials = (parts[0][0] + parts[-1][0]).upper() if len(parts) >= 2 else emp["name_en"][:2].upper()
        avatar_uri = make_monogram_svg_data_uri(initials, bg, accent)
        roles = ["platform_admin"] if emp.get("persona_role") == "platform_admin" else ["platform_user"]
        users.append({
            "userId": emp["id"],
            "displayName": emp["name_zh"],
            "name": emp["name_zh"],
            "nameEn": emp["name_en"],
            "email": emp["email"],
            "jobTitle": emp["title_zh"],
            "jobTitleEn": emp["title_en"],
            "avatarUrl": avatar_uri,
            "primaryDeptId": l2["id"],
            "deptIds": [l2["id"], l1["id"]],
            "ancestorDeptIds": [ROOT_ORG_ID, l1["id"]],
            "l1DeptId": l1["id"],
            "l1DeptName": l1["name_zh"],
            "l2DeptId": l2["id"],
            "l2DeptName": l2["name_zh"],
            "departmentPath": [ROOT_ORG_NAME, l1["name_zh"], l2["name_zh"]],
            "status": "active",
            "roles": roles,
            "permVersion": 1,
            "isDemoData": True,
            "lastEventTs": 1765965600000,
            "lastEventId": f"evt_np_{emp['id']}",
            "externalProvider": "mock",
            "externalSubjectId": f"np_acct_{emp['id']}",
            "attributes": {
                "email": emp["email"],
                "jobTitle": emp["title_zh"],
                "avatarUrl": avatar_uri,
                "deptIds": [l2["id"], l1["id"]],
                "ancestorDeptIds": [ROOT_ORG_ID, l1["id"]],
                "roles": roles,
                "permVersion": 1,
                "isDemoData": True,
            },
            "personaRole": emp.get("persona_role"),
        })

    return {
        "schemaVersion": 1,
        "dataVersion": DATA_VERSION,
        "generatedAt": PUBLISHED_AT,
        "departments": departments,
        "users": users,
    }


def write_parquet(path: Path, rows: list[dict[str, Any]], schema: pa.Schema) -> dict[str, Any]:
    path.parent.mkdir(parents=True, exist_ok=True)
    cols: dict[str, list[Any]] = {field.name: [] for field in schema}
    for row in rows:
        for field in schema:
            cols[field.name].append(row.get(field.name, None))
    table = pa.table(cols, schema=schema)
    pq.write_table(table, path, compression="snappy")
    raw_bytes = path.read_bytes()
    digest = hashlib.sha256(raw_bytes).hexdigest()
    return {
        "rows": len(rows),
        "bytes": len(raw_bytes),
        "sha256": digest,
    }


def main() -> None:
    rng = random.Random(SEED)
    directory = build_directory()

    # Map managers & PMs per L1 department
    managers_by_l1: dict[str, list[dict[str, Any]]] = defaultdict(list)
    pms_by_l1: dict[str, list[dict[str, Any]]] = defaultdict(list)
    emps_by_l1: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for emp in EMPLOYEES:
        l1_key = L2_BY_KEY[emp["l2"]]["l1_key"]
        emps_by_l1[l1_key].append(emp)
        if emp["is_manager"]:
            managers_by_l1[l1_key].append(emp)
        if emp["is_pm"]:
            pms_by_l1[l1_key].append(emp)

    # -----------------------------------------------------------------------
    # 1. Generate 45 Fictional Projects + Budget Reviews + Calendar Milestones
    # -----------------------------------------------------------------------
    projects_rows: list[dict[str, Any]] = []
    project_board_rows: list[dict[str, Any]] = []
    budget_review_rows: list[dict[str, Any]] = []
    milestone_rows: list[dict[str, Any]] = []

    reviewers = [e for e in EMPLOYEES if L2_BY_KEY[e["l2"]]["l1_key"] == "finance_ops"]
    stage_weights = [12, 6, 5, 6, 4, 4, 3, 2, 2, 1]  # Sums to 45

    stage_pool: list[dict[str, Any]] = []
    for st, cnt in zip(STAGES, stage_weights):
        stage_pool.extend([st] * cnt)
    rng.shuffle(stage_pool)

    for idx in range(45):
        client = CLIENTS[idx % len(CLIENTS)]
        l1_key = client["l1"]
        l1 = L1_BY_KEY[l1_key]
        l2_choices = [t for t in L2_TEAMS if t["l1_key"] == l1_key]
        l2 = l2_choices[idx % len(l2_choices)]
        l2_key = l2["key"]

        mgr_pool = managers_by_l1[l1_key] or emps_by_l1[l1_key]
        pm_pool = pms_by_l1[l1_key] or emps_by_l1[l1_key]
        mgr = mgr_pool[idx % len(mgr_pool)]
        pm = pm_pool[idx % len(pm_pool)]
        stage = stage_pool[idx]

        prj_id = f"NP-PRJ-{idx + 1:03d}"
        contract_no = f"NP-2026-{idx + 101:04d}"
        tpl = PROJECT_TEMPLATES[idx % len(PROJECT_TEMPLATES)]
        phase = "一期" if idx < 18 else ("二期" if idx < 36 else "升级专项")
        project_name = f"{client['name']}{tpl}（{phase}）"

        base_amt = rng.randint(90, 560) * 10_000 * l1["weight"]
        contract_amount = float(round(base_amt, -3))
        approved_budget = float(round(contract_amount * rng.uniform(0.54, 0.72), -2))

        entry_month = rng.randint(1, 9)
        entry_dt = clamp_date(2026, entry_month, rng.randint(3, 25))
        is_early = stage["key"] == "no_contract_delivery"
        contract_status = "待签约" if is_early else ("已归档" if stage["key"] != "not_started" else "审批中")
        archived_dt = None if is_early or stage["key"] == "not_started" else (entry_dt + timedelta(days=rng.randint(8, 26)))
        if archived_dt and archived_dt > REFERENCE_DATE:
            archived_dt = REFERENCE_DATE - timedelta(days=rng.randint(2, 10))
        milestone_dt = min(REFERENCE_DATE, entry_dt + timedelta(days=rng.randint(30, 140)))
        acceptance_dt = milestone_dt if stage["completed"] else None

        review_status = "通过" if idx % 7 != 0 else ("条件通过" if idx % 14 == 0 else "评审中")
        opp_status = "赢单" if not is_early else "商务推进"
        tag = "战略客户" if contract_amount >= 3_500_000 else ("重点交付" if stage["active"] else "常态维保")

        of = org_fields(l1_key, l2_key)
        search_doc = f"{prj_id} {contract_no} {project_name} {client['name']} {l1['name_zh']} {l2['name_zh']} {mgr['name_zh']} {pm['name_zh']} {stage['zh']}"

        proj_row = {
            "source_id": f"src_prj_{idx + 1:03d}",
            "project_id": prj_id,
            "contract_no": contract_no,
            "project_name": project_name,
            "client_name": client["name"],
            "dept_name": l1["name_zh"],
            "dept_key": l1_key,
            **of,
            "region": l1["region_zh"],
            "region_key": l1["region_key"],
            "city": client["city"],
            "pm_user_id": pm["id"],
            "pm_user_name": pm["name_zh"],
            "account_manager_id": mgr["id"],
            "account_manager_name": mgr["name_zh"],
            "stage": stage["zh"],
            "stage_code": stage["code"],
            "stage_key": stage["key"],
            "bucket_key": stage["bucket"],
            "stage_group": stage["group"],
            "stage_label_zh": stage["zh"],
            "stage_label_en": stage["en"],
            "is_active": stage["active"],
            "is_completed": stage["completed"],
            "is_at_risk": stage["risk"],
            "opportunity_status": opp_status,
            "contract_status": contract_status,
            "is_early_entry": is_early,
            "tags": tag,
            "contract_amount": contract_amount,
            "approved_budget": approved_budget,
            "budget_review_status": review_status,
            "entry_date": entry_dt.isoformat(),
            "contract_archived_date": archived_dt.isoformat() if archived_dt else None,
            "latest_milestone_date": milestone_dt.isoformat(),
            "current_milestone": stage["milestone"],
            "acceptance_date": acceptance_dt.isoformat() if acceptance_dt else None,
            "parent_project_id": None,
            "is_demo_data": True,
            "_search_doc": search_doc,
        }
        projects_rows.append(proj_row)

        project_board_rows.append({
            "project_id": prj_id,
            "contract_no": contract_no,
            "project_name": project_name,
            "dept_name": l1["name_zh"],
            "dept_key": l1_key,
            "l1_dept_id": of["l1_dept_id"],
            "l1_dept_name": of["l1_dept_name"],
            "org_unit_id": of["org_unit_id"],
            "org_unit_name": of["org_unit_name"],
            "org_path": of["org_path"],
            "org_path_ids": of["org_path_ids"],
            "org_node_ids": of["org_node_ids"],
            "region": l1["region_zh"],
            "region_key": l1["region_key"],
            "city": client["city"],
            "stage": stage["zh"],
            "stage_code": stage["code"],
            "stage_key": stage["key"],
            "stage_group": stage["group"],
            "stage_label_zh": stage["zh"],
            "stage_label_en": stage["en"],
            "is_active": stage["active"],
            "is_completed": stage["completed"],
            "is_at_risk": stage["risk"],
            "contract_amount": contract_amount,
            "is_demo_data": True,
        })

        reviewer = reviewers[idx % len(reviewers)]
        budget_review_rows.append({
            "source_id": f"src_br_{idx + 1:03d}",
            "project_id": prj_id,
            "contract_no": contract_no,
            "project_name": project_name,
            "dept_name": l1["name_zh"],
            "dept_key": l1_key,
            "l1_dept_id": of["l1_dept_id"],
            "l1_dept_name": of["l1_dept_name"],
            "org_unit_id": of["org_unit_id"],
            "org_unit_name": of["org_unit_name"],
            "org_path": of["org_path"],
            "org_path_ids": of["org_path_ids"],
            "org_node_ids": of["org_node_ids"],
            "region": l1["region_zh"],
            "region_key": l1["region_key"],
            "city": client["city"],
            "budget_review_status": review_status,
            "approved_budget": approved_budget,
            "reviewed_date": entry_dt.isoformat(),
            "reviewer_id": reviewer["id"],
            "reviewer_name": reviewer["name_zh"],
            "is_demo_data": True,
            "_search_doc": f"{prj_id} {contract_no} {project_name} {review_status} {reviewer['name_zh']}",
        })

        milestone_rows.append({
            "event_date": milestone_dt.isoformat(),
            "project_id": prj_id,
            "dept_name": l1["name_zh"],
            "dept_key": l1_key,
            "l1_dept_id": of["l1_dept_id"],
            "l1_dept_name": of["l1_dept_name"],
            "org_unit_id": of["org_unit_id"],
            "org_unit_name": of["org_unit_name"],
            "org_path": of["org_path"],
            "org_path_ids": of["org_path_ids"],
            "org_node_ids": of["org_node_ids"],
            "milestone": f"{project_name} · {stage['milestone']}",
            "is_demo_data": True,
        })

    # -----------------------------------------------------------------------
    # 2. Generate Multi-Month Collections & Expenses (100% Reconciled)
    # -----------------------------------------------------------------------
    collections_rows: list[dict[str, Any]] = []
    expenses_rows: list[dict[str, Any]] = []
    ledger_rows: list[dict[str, Any]] = []

    coll_seq = 1
    exp_seq = 1

    # Collections: 3-5 installments per project (actual + in-transit/planned)
    for proj in projects_rows:
        l1_key = proj["dept_key"]
        l1 = L1_BY_KEY[l1_key]
        l2_key = next(t["key"] for t in L2_TEAMS if t["id"] == proj["l2_dept_id"])
        of = org_fields(l1_key, l2_key)
        entry_dt = date.fromisoformat(proj["entry_date"])
        num_installments = rng.randint(3, 5)
        remaining = proj["contract_amount"]
        for k in range(num_installments):
            share = rng.uniform(0.18, 0.32) if k < num_installments - 1 else 0.22
            amt = float(round(min(remaining, proj["contract_amount"] * share), 2))
            if amt <= 0:
                continue
            remaining = max(0.0, remaining - amt)
            m_offset = min(12, entry_dt.month + k * 2)
            day = rng.randint(2, 26)
            if m_offset == 12:
                day = rng.choice([3, 6, 9, 12, 15, 16, 17])
            biz_dt = clamp_date(2026, m_offset, day)
            biz_month = biz_dt.strftime("%Y-%m")

            is_actual = k < num_installments - 1 or proj["is_completed"]
            status_zh = "已回款" if is_actual else "在途回款"
            status_kind = "active"
            cf_code = "COLL_ACTUAL" if is_actual else "COLL_PLANNED_YEAR"
            cf_item = "实际回款" if is_actual else "年内有效回款计划"
            included = is_actual
            risk = "低风险" if is_actual else rng.choice(["低风险", "中风险", "高风险"])
            src_id = f"NP-COL-{coll_seq:05d}"
            vch_no = f"VCH-C-2026-{coll_seq:05d}"
            coll_seq += 1

            note = f"{proj['client_name']} 第{k + 1}期里程碑回款"
            collections_rows.append({
                "source_id": src_id,
                "voucher_no": vch_no,
                "contract_no": proj["contract_no"],
                "project_name": proj["project_name"],
                "client_name": proj["client_name"],
                "dept_name": l1["name_zh"],
                "attribution_dept": l1["name_zh"],
                "dept_key": l1_key,
                **of,
                "region": proj["region"],
                "region_key": proj["region_key"],
                "city": proj["city"],
                "collection_status": status_zh,
                "status_kind": status_kind,
                "cashflow_item": cf_item,
                "cashflow_item_code": cf_code,
                "direction": "INFLOW",
                "included_in_net_cashflow": included,
                "is_period_expense": False,
                "amount": amt,
                "biz_date": biz_dt.isoformat(),
                "biz_month": biz_month,
                "expected_collection_date": (biz_dt + timedelta(days=15)).isoformat(),
                "risk_level": risk,
                "user_id": proj["account_manager_id"],
                "account_manager_id": proj["account_manager_id"],
                "account_manager_name": proj["account_manager_name"],
                "note": note,
                "is_demo_data": True,
                "_search_doc": f"{src_id} {vch_no} {proj['contract_no']} {proj['project_name']} {proj['client_name']} {l1['name_zh']} {cf_item}",
            })

            if included:
                ledger_rows.append({
                    "source_id": src_id,
                    "direction": "INFLOW",
                    "cashflow_item": cf_item,
                    "cashflow_item_code": cf_code,
                    "operating_classification": "operating",
                    "outflow_bucket": None,
                    "biz_date": biz_dt.isoformat(),
                    "biz_month": biz_month,
                    "raw_dept": l1["name_zh"],
                    "attribution_dept": l1["name_zh"],
                    "raw_l1_dept_id": of["l1_dept_id"],
                    "raw_l1_dept_name": of["l1_dept_name"],
                    **of,
                    "region": proj["region"],
                    "region_key": proj["region_key"],
                    "city": proj["city"],
                    "user_id": proj["account_manager_id"],
                    "is_period_expense": False,
                    "period_rule": "NONE",
                    "amount": amt,
                    "signed_amount": amt,
                    "contract_no": proj["contract_no"],
                    "is_demo_data": True,
                    "_search_doc": f"{src_id} {proj['contract_no']} {proj['client_name']} {l1['name_zh']} {cf_item}",
                })

    # Ensure latest business day (2026-12-17) has rich activity across all 6 departments
    for d_idx, l1 in enumerate(L1_DEPTS):
        l1_projs = [p for p in projects_rows if p["dept_key"] == l1["key"]]
        if not l1_projs:
            continue
        proj = l1_projs[0]
        l2_key = next(t["key"] for t in L2_TEAMS if t["id"] == proj["l2_dept_id"])
        of = org_fields(l1["key"], l2_key)
        amt = float(round(rng.uniform(220_000, 680_000) * l1["weight"], 2))
        src_id = f"NP-COL-{coll_seq:05d}"
        vch_no = f"VCH-C-2026-{coll_seq:05d}"
        coll_seq += 1
        collections_rows.append({
            "source_id": src_id,
            "voucher_no": vch_no,
            "contract_no": proj["contract_no"],
            "project_name": proj["project_name"],
            "client_name": proj["client_name"],
            "dept_name": l1["name_zh"],
            "attribution_dept": l1["name_zh"],
            "dept_key": l1["key"],
            **of,
            "region": proj["region"],
            "region_key": proj["region_key"],
            "city": proj["city"],
            "collection_status": "已回款",
            "status_kind": "active",
            "cashflow_item": "实际回款",
            "cashflow_item_code": "COLL_ACTUAL",
            "direction": "INFLOW",
            "included_in_net_cashflow": True,
            "is_period_expense": False,
            "amount": amt,
            "biz_date": REFERENCE_DATE.isoformat(),
            "biz_month": "2026-12",
            "expected_collection_date": REFERENCE_DATE.isoformat(),
            "risk_level": "低风险",
            "user_id": proj["account_manager_id"],
            "account_manager_id": proj["account_manager_id"],
            "account_manager_name": proj["account_manager_name"],
            "note": f"{proj['client_name']} 年末验收款到账",
            "is_demo_data": True,
            "_search_doc": f"{src_id} {vch_no} {proj['contract_no']} {proj['project_name']} {proj['client_name']} {l1['name_zh']} 实际回款",
        })
        ledger_rows.append({
            "source_id": src_id,
            "direction": "INFLOW",
            "cashflow_item": "实际回款",
            "cashflow_item_code": "COLL_ACTUAL",
            "operating_classification": "operating",
            "outflow_bucket": None,
            "biz_date": REFERENCE_DATE.isoformat(),
            "biz_month": "2026-12",
            "raw_dept": l1["name_zh"],
            "attribution_dept": l1["name_zh"],
            "raw_l1_dept_id": of["l1_dept_id"],
            "raw_l1_dept_name": of["l1_dept_name"],
            **of,
            "region": proj["region"],
            "region_key": proj["region_key"],
            "city": proj["city"],
            "user_id": proj["account_manager_id"],
            "is_period_expense": False,
            "period_rule": "NONE",
            "amount": amt,
            "signed_amount": amt,
            "contract_no": proj["contract_no"],
            "is_demo_data": True,
            "_search_doc": f"{src_id} {proj['contract_no']} {proj['client_name']} {l1['name_zh']} 实际回款",
        })

    # Expenses across all 12 months x 6 departments x expense categories
    for month_idx, biz_month in enumerate(MONTHS, start=1):
        for l1 in L1_DEPTS:
            l1_key = l1["key"]
            l2_list = [t for t in L2_TEAMS if t["l1_key"] == l1_key]
            l1_projs = [p for p in projects_rows if p["dept_key"] == l1_key]
            dept_emps = emps_by_l1[l1_key]
            # Monthly base spend per department scaled by weight
            monthly_budget = 620_000 * l1["weight"] * rng.uniform(0.88, 1.15)

            for cat_idx, (cf_code, cf_item, _web_cat, bucket, exp_cat, share) in enumerate(EXPENSE_TYPES):
                l2 = l2_list[(month_idx + cat_idx) % len(l2_list)]
                of = org_fields(l1_key, l2["key"])
                op = dept_emps[(month_idx + cat_idx) % len(dept_emps)]
                proj = l1_projs[(month_idx + cat_idx) % len(l1_projs)] if l1_projs else None
                amt = float(round(monthly_budget * share * rng.uniform(0.82, 1.18), 2))
                day = 17 if (month_idx == 12 and cat_idx in (0, 1, 3)) else min(26, 4 + cat_idx * 3 + rng.randint(0, 2))
                biz_dt = clamp_date(2026, month_idx, day)
                is_period = (l1_key == "product_rd" and cf_code == "EXP_RD_WORKHOUR" and month_idx % 3 == 0)
                period_rule = "RULE_OPPORTUNITY" if is_period else "NONE"
                attr_dept = "研发期间费用归集" if is_period else l1["name_zh"]
                attr_dept_key = "rd_period_pool" if is_period else l1_key

                src_id = f"NP-EXP-{exp_seq:05d}"
                vch_no = f"VCH-E-2026-{exp_seq:05d}"
                exp_seq += 1

                remark = f"{l2['name_zh']} {biz_month} {exp_cat}"
                expenses_rows.append({
                    "source_id": src_id,
                    "voucher_no": vch_no,
                    "expense_category": exp_cat,
                    "cashflow_item": cf_item,
                    "cashflow_item_code": cf_code,
                    "outflow_bucket": bucket,
                    "operating_classification": "operating",
                    "included_in_net_cashflow": True,
                    "raw_dept": l1["name_zh"],
                    "raw_dept_key": l1_key,
                    "attribution_dept": attr_dept,
                    "attribution_dept_key": attr_dept_key,
                    "raw_l1_dept_id": of["l1_dept_id"],
                    "raw_l1_dept_name": of["l1_dept_name"],
                    **of,
                    "region": l1["region_zh"],
                    "region_key": l1["region_key"],
                    "city": l2["city"],
                    "dept_region": "产研大区" if l1_key == "product_rd" else ("总部职能" if l1_key == "finance_ops" else "业务大区"),
                    "user_id": op["id"],
                    "operator_user_id": op["id"],
                    "operator_user_name": op["name_zh"],
                    "contract_no": proj["contract_no"] if proj and cf_code not in ("EXP_OFFICE_AMORT", "EXP_LABOR_COST") else None,
                    "opportunity_status": proj["opportunity_status"] if proj else "赢单",
                    "is_early_entry": False,
                    "approval_status": "已通过",
                    "approval_kind": "active",
                    "contract_archived_date": proj["contract_archived_date"] if proj else None,
                    "biz_date": biz_dt.isoformat(),
                    "biz_month": biz_month,
                    "is_period_expense": is_period,
                    "period_rule": period_rule,
                    "amount": amt,
                    "signed_amount": -amt,
                    "remark": remark,
                    "is_demo_data": True,
                    "_search_doc": f"{src_id} {vch_no} {l1['name_zh']} {l2['name_zh']} {op['name_zh']} {cf_item} {remark}",
                })

                ledger_rows.append({
                    "source_id": src_id,
                    "direction": "OUTFLOW",
                    "cashflow_item": cf_item,
                    "cashflow_item_code": cf_code,
                    "operating_classification": "operating",
                    "outflow_bucket": bucket,
                    "biz_date": biz_dt.isoformat(),
                    "biz_month": biz_month,
                    "raw_dept": l1["name_zh"],
                    "attribution_dept": attr_dept,
                    "raw_l1_dept_id": of["l1_dept_id"],
                    "raw_l1_dept_name": of["l1_dept_name"],
                    **of,
                    "region": l1["region_zh"],
                    "region_key": l1["region_key"],
                    "city": l2["city"],
                    "user_id": op["id"],
                    "is_period_expense": is_period,
                    "period_rule": period_rule,
                    "amount": amt,
                    "signed_amount": -amt,
                    "contract_no": proj["contract_no"] if proj and cf_code not in ("EXP_OFFICE_AMORT", "EXP_LABOR_COST") else None,
                    "is_demo_data": True,
                    "_search_doc": f"{src_id} {l1['name_zh']} {l2['name_zh']} {op['name_zh']} {cf_item}",
                })

    # -----------------------------------------------------------------------
    # 3. Roll up Monthly Cube, Dept Monthly Summary, Daily Cashflow Summary, Account Managers
    # -----------------------------------------------------------------------
    cube_acc: dict[tuple[str, str], dict[str, float]] = defaultdict(
        lambda: {
            "coll_actual": 0.0,
            "coll_planned_year": 0.0,
            "exp_labor": 0.0,
            "exp_reimb": 0.0,
            "exp_proc": 0.0,
            "exp_outsource": 0.0,
            "exp_tax_amort": 0.0,
        }
    )

    for c in collections_rows:
        key = (c["biz_month"], c["dept_key"])
        if c["cashflow_item_code"] == "COLL_ACTUAL":
            cube_acc[key]["coll_actual"] += c["amount"]
        else:
            cube_acc[key]["coll_planned_year"] += c["amount"]

    for e in expenses_rows:
        dept_k = e["raw_dept_key"]
        key = (e["biz_month"], dept_k)
        bucket = e["outflow_bucket"]
        if bucket in cube_acc[key]:
            cube_acc[key][bucket] += e["amount"]

    monthly_cube_rows: list[dict[str, Any]] = []
    dept_monthly_rows: list[dict[str, Any]] = []
    for biz_month in MONTHS:
        for l1 in L1_DEPTS:
            m = cube_acc[(biz_month, l1["key"])]
            of = org_fields(l1["key"])
            total_out = round(
                m["exp_labor"] + m["exp_reimb"] + m["exp_proc"] + m["exp_outsource"] + m["exp_tax_amort"],
                2,
            )
            coll_act = round(m["coll_actual"], 2)
            net_cf = round(coll_act - total_out, 2)
            base = {
                "biz_month": biz_month,
                "attribution_dept": l1["name_zh"],
                "attribution_dept_key": l1["key"],
                "l1_dept_id": of["l1_dept_id"],
                "l1_dept_name": of["l1_dept_name"],
                "org_unit_id": of["org_unit_id"],
                "org_unit_name": of["org_unit_name"],
                "org_path": of["org_path"],
                "org_path_ids": of["org_path_ids"],
                "org_node_ids": of["org_node_ids"],
                "coll_actual": coll_act,
                "exp_labor": round(m["exp_labor"], 2),
                "exp_reimb": round(m["exp_reimb"], 2),
                "exp_proc": round(m["exp_proc"], 2),
                "exp_outsource": round(m["exp_outsource"], 2),
                "exp_tax_amort": round(m["exp_tax_amort"], 2),
                "total_outflow": total_out,
                "net_cashflow": net_cf,
                "is_demo_data": True,
            }
            monthly_cube_rows.append(base)
            dept_monthly_rows.append({
                "source_id": f"dms_{biz_month}_{l1['key']}",
                **base,
                "coll_planned_year": round(m["coll_planned_year"], 2),
            })

    # Daily cashflow summary
    daily_acc: dict[tuple[str, str, str, str, str, str, bool], dict[str, Any]] = {}
    cf_code_to_web_cat = {
        "COLL_ACTUAL": "actual_collection",
        "COLL_PLANNED_YEAR": "planned_collection",
        "EXP_LABOR_COST": "labor",
        "EXP_REIMB_DOMESTIC": "employee_reimb",
        "EXP_MEITUAN_DIRECT": "direct_pay",
        "EXP_PROJ_PROC": "project_procurement",
        "EXP_OUTSOURCE_CN_Q2PLUS": "outsource_cn_q2plus",
        "EXP_RD_WORKHOUR": "rd_manhour",
        "EXP_OFFICE_AMORT": "office_amort",
    }

    for row in ledger_rows:
        l1_key = next((d["key"] for d in L1_DEPTS if d["id"] == row["l1_dept_id"]), "east_delivery")
        l2_id = row["l2_dept_id"] or ""
        cat_key = cf_code_to_web_cat.get(row["cashflow_item_code"], "labor")
        gkey = (row["biz_date"], row["biz_month"], l1_key, l2_id, row["direction"], cat_key, bool(row["is_period_expense"]))
        if gkey not in daily_acc:
            l1 = L1_BY_KEY[l1_key]
            l2_match = next((t["key"] for t in L2_TEAMS if t["id"] == l2_id), None)
            of = org_fields(l1_key, l2_match)
            daily_acc[gkey] = {
                "biz_date": row["biz_date"],
                "biz_month": row["biz_month"],
                "dept_key": l1_key,
                "attribution_dept": row["attribution_dept"],
                **of,
                "direction": row["direction"],
                "category_key": cat_key,
                "is_period_expense": bool(row["is_period_expense"]),
                "amount_cny": 0.0,
                "record_count": 0.0,
                "is_demo_data": True,
            }
        daily_acc[gkey]["amount_cny"] = round(daily_acc[gkey]["amount_cny"] + row["amount"], 2)
        daily_acc[gkey]["record_count"] += 1.0

    daily_cashflow_rows = sorted(daily_acc.values(), key=lambda r: (r["biz_date"], r["dept_key"], r["direction"]), reverse=True)

    # Account managers monthly rollup
    mgr_rows: list[dict[str, Any]] = []
    mgr_seq = 1
    active_managers = [e for e in EMPLOYEES if e["is_manager"]]
    for biz_month in MONTHS:
        for mgr in active_managers:
            l2 = L2_BY_KEY[mgr["l2"]]
            l1 = L1_BY_KEY[l2["l1_key"]]
            of = org_fields(l1["key"], l2["key"])
            mgr_projs = [p for p in projects_rows if p["account_manager_id"] == mgr["id"]]
            mgr_colls = [
                c["amount"] for c in collections_rows
                if c["account_manager_id"] == mgr["id"]
                and c["biz_month"] == biz_month
                and c["cashflow_item_code"] == "COLL_ACTUAL"
            ]
            coll_sum = round(sum(mgr_colls), 2)
            outflow_sum = round(coll_sum * rng.uniform(0.45, 0.72) + rng.uniform(45_000, 120_000), 2)
            signed_sum = round(sum(p["contract_amount"] for p in mgr_projs) / 12.0, 2)
            high_risk = float(sum(1 for p in mgr_projs if p["is_at_risk"]))
            mgr_rows.append({
                "source_id": f"am_{mgr_seq:05d}",
                "biz_month": biz_month,
                "account_manager_id": mgr["id"],
                "account_manager_name": mgr["name_zh"],
                "dept_name": l1["name_zh"],
                "dept_key": l1["key"],
                **of,
                "project_count": float(len(mgr_projs)),
                "signed_contract_amount": signed_sum,
                "actual_collection_amount": coll_sum,
                "outflow_amount": outflow_sum,
                "net_contribution_amount": round(coll_sum - outflow_sum, 2),
                "high_risk_projects": high_risk,
                "is_demo_data": True,
                "_search_doc": f"{mgr['id']} {mgr['name_zh']} {l1['name_zh']} {l2['name_zh']} {biz_month}",
            })
            mgr_seq += 1

    current_month_daily_rows = [r for r in ledger_rows if r["biz_month"] == "2026-12"]
    current_month_daily_rows.sort(key=lambda r: r["biz_date"], reverse=True)
    ledger_rows.sort(key=lambda r: r["biz_date"], reverse=True)

    # -----------------------------------------------------------------------
    # 4. Write All 12 Physical Parquet Files with Explicit Schemas
    # -----------------------------------------------------------------------
    org_fields_pa = [
        ("org_unit_id", pa.string()),
        ("org_unit_name", pa.string()),
        ("org_path", pa.string()),
        ("org_path_ids", pa.string()),
        ("org_node_ids", pa.string()),
    ]
    full_org_pa = [
        ("l1_dept_id", pa.string()),
        ("l1_dept_name", pa.string()),
        ("l2_dept_id", pa.string()),
        ("l2_dept_name", pa.string()),
        ("owner_l2_dept_id", pa.string()),
        ("owner_l2_dept_name", pa.string()),
        ("l3_dept_id", pa.string()),
        ("l3_dept_name", pa.string()),
        *org_fields_pa,
    ]

    schemas: dict[str, pa.Schema] = {
        "ads/monthly_cube.parquet": pa.schema([
            ("biz_month", pa.string()),
            ("attribution_dept", pa.string()),
            ("attribution_dept_key", pa.string()),
            ("l1_dept_id", pa.string()),
            ("l1_dept_name", pa.string()),
            *org_fields_pa,
            ("coll_actual", pa.float64()),
            ("exp_labor", pa.float64()),
            ("exp_reimb", pa.float64()),
            ("exp_proc", pa.float64()),
            ("exp_outsource", pa.float64()),
            ("exp_tax_amort", pa.float64()),
            ("total_outflow", pa.float64()),
            ("net_cashflow", pa.float64()),
            ("is_demo_data", pa.bool_()),
        ]),
        "ads/dept_monthly_summary.parquet": pa.schema([
            ("source_id", pa.string()),
            ("biz_month", pa.string()),
            ("attribution_dept", pa.string()),
            ("attribution_dept_key", pa.string()),
            ("l1_dept_id", pa.string()),
            ("l1_dept_name", pa.string()),
            *org_fields_pa,
            ("coll_actual", pa.float64()),
            ("coll_planned_year", pa.float64()),
            ("exp_labor", pa.float64()),
            ("exp_reimb", pa.float64()),
            ("exp_proc", pa.float64()),
            ("exp_outsource", pa.float64()),
            ("exp_tax_amort", pa.float64()),
            ("total_outflow", pa.float64()),
            ("net_cashflow", pa.float64()),
            ("is_demo_data", pa.bool_()),
        ]),
        "ads/daily_cashflow_summary.parquet": pa.schema([
            ("biz_date", pa.string()),
            ("biz_month", pa.string()),
            ("dept_key", pa.string()),
            ("attribution_dept", pa.string()),
            ("l1_dept_id", pa.string()),
            ("l1_dept_name", pa.string()),
            ("l2_dept_id", pa.string()),
            ("l2_dept_name", pa.string()),
            ("l3_dept_id", pa.string()),
            ("l3_dept_name", pa.string()),
            *org_fields_pa,
            ("direction", pa.string()),
            ("category_key", pa.string()),
            ("is_period_expense", pa.bool_()),
            ("amount_cny", pa.float64()),
            ("record_count", pa.float64()),
            ("is_demo_data", pa.bool_()),
        ]),
        "ads/projects.parquet": pa.schema([
            ("source_id", pa.string()),
            ("project_id", pa.string()),
            ("contract_no", pa.string()),
            ("project_name", pa.string()),
            ("client_name", pa.string()),
            ("dept_name", pa.string()),
            ("dept_key", pa.string()),
            *full_org_pa,
            ("region", pa.string()),
            ("region_key", pa.string()),
            ("city", pa.string()),
            ("pm_user_id", pa.string()),
            ("pm_user_name", pa.string()),
            ("account_manager_id", pa.string()),
            ("account_manager_name", pa.string()),
            ("stage", pa.string()),
            ("stage_code", pa.string()),
            ("stage_key", pa.string()),
            ("bucket_key", pa.string()),
            ("stage_group", pa.string()),
            ("stage_label_zh", pa.string()),
            ("stage_label_en", pa.string()),
            ("is_active", pa.bool_()),
            ("is_completed", pa.bool_()),
            ("is_at_risk", pa.bool_()),
            ("opportunity_status", pa.string()),
            ("contract_status", pa.string()),
            ("is_early_entry", pa.bool_()),
            ("tags", pa.string()),
            ("contract_amount", pa.float64()),
            ("approved_budget", pa.float64()),
            ("budget_review_status", pa.string()),
            ("entry_date", pa.string()),
            ("contract_archived_date", pa.string()),
            ("latest_milestone_date", pa.string()),
            ("current_milestone", pa.string()),
            ("acceptance_date", pa.string()),
            ("parent_project_id", pa.string()),
            ("is_demo_data", pa.bool_()),
            ("_search_doc", pa.string()),
        ]),
        "ads/project_board.parquet": pa.schema([
            ("project_id", pa.string()),
            ("contract_no", pa.string()),
            ("project_name", pa.string()),
            ("dept_name", pa.string()),
            ("dept_key", pa.string()),
            ("l1_dept_id", pa.string()),
            ("l1_dept_name", pa.string()),
            *org_fields_pa,
            ("region", pa.string()),
            ("region_key", pa.string()),
            ("city", pa.string()),
            ("stage", pa.string()),
            ("stage_code", pa.string()),
            ("stage_key", pa.string()),
            ("stage_group", pa.string()),
            ("stage_label_zh", pa.string()),
            ("stage_label_en", pa.string()),
            ("is_active", pa.bool_()),
            ("is_completed", pa.bool_()),
            ("is_at_risk", pa.bool_()),
            ("contract_amount", pa.float64()),
            ("is_demo_data", pa.bool_()),
        ]),
        "ads/budget_reviews.parquet": pa.schema([
            ("source_id", pa.string()),
            ("project_id", pa.string()),
            ("contract_no", pa.string()),
            ("project_name", pa.string()),
            ("dept_name", pa.string()),
            ("dept_key", pa.string()),
            ("l1_dept_id", pa.string()),
            ("l1_dept_name", pa.string()),
            *org_fields_pa,
            ("region", pa.string()),
            ("region_key", pa.string()),
            ("city", pa.string()),
            ("budget_review_status", pa.string()),
            ("approved_budget", pa.float64()),
            ("reviewed_date", pa.string()),
            ("reviewer_id", pa.string()),
            ("reviewer_name", pa.string()),
            ("is_demo_data", pa.bool_()),
            ("_search_doc", pa.string()),
        ]),
        "ads/collections.parquet": pa.schema([
            ("source_id", pa.string()),
            ("voucher_no", pa.string()),
            ("contract_no", pa.string()),
            ("project_name", pa.string()),
            ("client_name", pa.string()),
            ("dept_name", pa.string()),
            ("attribution_dept", pa.string()),
            ("dept_key", pa.string()),
            *full_org_pa,
            ("region", pa.string()),
            ("region_key", pa.string()),
            ("city", pa.string()),
            ("collection_status", pa.string()),
            ("status_kind", pa.string()),
            ("cashflow_item", pa.string()),
            ("cashflow_item_code", pa.string()),
            ("direction", pa.string()),
            ("included_in_net_cashflow", pa.bool_()),
            ("is_period_expense", pa.bool_()),
            ("amount", pa.float64()),
            ("biz_date", pa.string()),
            ("biz_month", pa.string()),
            ("expected_collection_date", pa.string()),
            ("risk_level", pa.string()),
            ("user_id", pa.string()),
            ("account_manager_id", pa.string()),
            ("account_manager_name", pa.string()),
            ("note", pa.string()),
            ("is_demo_data", pa.bool_()),
            ("_search_doc", pa.string()),
        ]),
        "ads/expenses.parquet": pa.schema([
            ("source_id", pa.string()),
            ("voucher_no", pa.string()),
            ("expense_category", pa.string()),
            ("cashflow_item", pa.string()),
            ("cashflow_item_code", pa.string()),
            ("outflow_bucket", pa.string()),
            ("operating_classification", pa.string()),
            ("included_in_net_cashflow", pa.bool_()),
            ("raw_dept", pa.string()),
            ("raw_dept_key", pa.string()),
            ("attribution_dept", pa.string()),
            ("attribution_dept_key", pa.string()),
            ("raw_l1_dept_id", pa.string()),
            ("raw_l1_dept_name", pa.string()),
            *full_org_pa,
            ("region", pa.string()),
            ("region_key", pa.string()),
            ("city", pa.string()),
            ("dept_region", pa.string()),
            ("user_id", pa.string()),
            ("operator_user_id", pa.string()),
            ("operator_user_name", pa.string()),
            ("contract_no", pa.string()),
            ("opportunity_status", pa.string()),
            ("is_early_entry", pa.bool_()),
            ("approval_status", pa.string()),
            ("approval_kind", pa.string()),
            ("contract_archived_date", pa.string()),
            ("biz_date", pa.string()),
            ("biz_month", pa.string()),
            ("is_period_expense", pa.bool_()),
            ("period_rule", pa.string()),
            ("amount", pa.float64()),
            ("signed_amount", pa.float64()),
            ("remark", pa.string()),
            ("is_demo_data", pa.bool_()),
            ("_search_doc", pa.string()),
        ]),
        "ads/account_managers.parquet": pa.schema([
            ("source_id", pa.string()),
            ("biz_month", pa.string()),
            ("account_manager_id", pa.string()),
            ("account_manager_name", pa.string()),
            ("dept_name", pa.string()),
            ("dept_key", pa.string()),
            *full_org_pa,
            ("project_count", pa.float64()),
            ("signed_contract_amount", pa.float64()),
            ("actual_collection_amount", pa.float64()),
            ("outflow_amount", pa.float64()),
            ("net_contribution_amount", pa.float64()),
            ("high_risk_projects", pa.float64()),
            ("is_demo_data", pa.bool_()),
            ("_search_doc", pa.string()),
        ]),
        "ads/calendar_milestones.parquet": pa.schema([
            ("event_date", pa.string()),
            ("project_id", pa.string()),
            ("dept_name", pa.string()),
            ("dept_key", pa.string()),
            ("l1_dept_id", pa.string()),
            ("l1_dept_name", pa.string()),
            *org_fields_pa,
            ("milestone", pa.string()),
            ("is_demo_data", pa.bool_()),
        ]),
        "ads/current_month_daily.parquet": pa.schema([
            ("source_id", pa.string()),
            ("direction", pa.string()),
            ("cashflow_item", pa.string()),
            ("cashflow_item_code", pa.string()),
            ("operating_classification", pa.string()),
            ("outflow_bucket", pa.string()),
            ("biz_date", pa.string()),
            ("biz_month", pa.string()),
            ("raw_dept", pa.string()),
            ("attribution_dept", pa.string()),
            ("raw_l1_dept_id", pa.string()),
            ("raw_l1_dept_name", pa.string()),
            *full_org_pa,
            ("region", pa.string()),
            ("region_key", pa.string()),
            ("city", pa.string()),
            ("user_id", pa.string()),
            ("is_period_expense", pa.bool_()),
            ("period_rule", pa.string()),
            ("amount", pa.float64()),
            ("signed_amount", pa.float64()),
            ("contract_no", pa.string()),
            ("is_demo_data", pa.bool_()),
            ("_search_doc", pa.string()),
        ]),
        "dwd/active_rows.parquet": pa.schema([
            ("source_id", pa.string()),
            ("direction", pa.string()),
            ("cashflow_item", pa.string()),
            ("cashflow_item_code", pa.string()),
            ("operating_classification", pa.string()),
            ("outflow_bucket", pa.string()),
            ("biz_date", pa.string()),
            ("biz_month", pa.string()),
            ("raw_dept", pa.string()),
            ("attribution_dept", pa.string()),
            ("raw_l1_dept_id", pa.string()),
            ("raw_l1_dept_name", pa.string()),
            *full_org_pa,
            ("region", pa.string()),
            ("region_key", pa.string()),
            ("city", pa.string()),
            ("user_id", pa.string()),
            ("is_period_expense", pa.bool_()),
            ("period_rule", pa.string()),
            ("amount", pa.float64()),
            ("signed_amount", pa.float64()),
            ("contract_no", pa.string()),
            ("is_demo_data", pa.bool_()),
            ("_search_doc", pa.string()),
        ]),
    }

    datasets_by_path: dict[str, list[dict[str, Any]]] = {
        "ads/monthly_cube.parquet": monthly_cube_rows,
        "ads/dept_monthly_summary.parquet": dept_monthly_rows,
        "ads/daily_cashflow_summary.parquet": daily_cashflow_rows,
        "ads/projects.parquet": projects_rows,
        "ads/project_board.parquet": project_board_rows,
        "ads/budget_reviews.parquet": budget_review_rows,
        "ads/collections.parquet": collections_rows,
        "ads/expenses.parquet": expenses_rows,
        "ads/account_managers.parquet": mgr_rows,
        "ads/calendar_milestones.parquet": milestone_rows,
        "ads/current_month_daily.parquet": current_month_daily_rows,
        "dwd/active_rows.parquet": ledger_rows,
    }

    artifacts_meta: dict[str, dict[str, Any]] = {}
    for rel_path, rows in datasets_by_path.items():
        abs_path = OUT_ROOT / rel_path
        meta = write_parquet(abs_path, rows, schemas[rel_path])
        # Verify readability with DuckDB
        con = duckdb.connect(":memory:")
        cnt = con.execute(f"SELECT COUNT(*) FROM read_parquet('{abs_path.as_posix()}')").fetchone()[0]
        con.close()
        assert cnt == len(rows), f"Row count mismatch for {rel_path}: {cnt} != {len(rows)}"
        artifacts_meta[rel_path] = {
            "path": rel_path,
            "url": f"/showcase-data/{rel_path}",
            **meta,
        }

    manifest = {
        "schemaVersion": 1,
        "domainId": "novapulse",
        "dataVersion": DATA_VERSION,
        "publishedAt": PUBLISHED_AT,
        "isDemoData": True,
        "seed": SEED,
        "summary": {
            "departments": len(L1_DEPTS),
            "subDepartments": len(L2_TEAMS),
            "employees": len(EMPLOYEES),
            "clients": len(CLIENTS),
            "projects": len(projects_rows),
            "collections": len(collections_rows),
            "expenses": len(expenses_rows),
            "ledgerRows": len(ledger_rows),
        },
        "artifacts": artifacts_meta,
    }

    OUT_ROOT.mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    (OUT_ROOT / "directory.json").write_text(
        json.dumps(directory, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    print(
        f"Generated NovaPulse BI Parquet lakehouse ({DATA_VERSION}): "
        f"{len(artifacts_meta)} Parquet files, {len(projects_rows)} projects, "
        f"{len(CLIENTS)} clients, {len(EMPLOYEES)} employees, "
        f"{len(collections_rows)} collections, {len(expenses_rows)} expenses."
    )


if __name__ == "__main__":
    main()
