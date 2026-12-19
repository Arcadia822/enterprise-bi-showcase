#!/usr/bin/env python3
"""
Deterministic 100% fictional global dataset, Apache Parquet lakehouse, and
instant-paint JSON bootstrap generator for NovaPulse BI (星澜经营驾驶舱).

Produces:
  - apps/web/public/showcase-data/ads/*.parquet
  - apps/web/public/showcase-data/dwd/active_rows.parquet
  - apps/web/public/showcase-data/manifest.json
  - apps/web/public/showcase-data/directory.json
  - apps/web/public/showcase-data/bootstrap.json

Usage:
  uv run --with pyarrow --with duckdb python3 scripts/generate-showcase-data.py
"""

from __future__ import annotations

import hashlib
import json
import random
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

SEED = 20261217
DATA_VERSION = "2026.12.17-showcase.2"
ANCHOR_DATE_STR = "2026-12-17"
PUBLISHED_AT = "2026-12-17T11:00:00.000Z"
REFERENCE_DATE = date(2026, 12, 17)
MONTHS = [f"2026-{m:02d}" for m in range(1, 13)]

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = REPO_ROOT / "apps" / "web" / "public" / "showcase-data"

# ---------------------------------------------------------------------------
# Fictional Organization Hierarchy (6 L1 Business Units + 12 Global L2 Teams)
# ---------------------------------------------------------------------------
ROOT_ORG_ID = "DEPT_ROOT"
ROOT_ORG_NAME = "星澜数智科技"

L1_DEPTS = [
    {
        "key": "east_delivery",
        "id": "DEPT_EAST_DELIVERY",
        "name_zh": "亚太大区交付部",
        "name_en": "APAC Delivery",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "上海",
        "weight": 1.35,
    },
    {
        "key": "south_solutions",
        "id": "DEPT_SOUTH_SOLUTIONS",
        "name_zh": "东南亚与中东方案部",
        "name_en": "SEA & MEA Solutions",
        "region_key": "southeast_asia",
        "region_zh": "东南亚",
        "city": "新加坡",
        "weight": 1.15,
    },
    {
        "key": "north_gov",
        "id": "DEPT_NORTH_GOV",
        "name_zh": "欧洲企业与政务部",
        "name_en": "Europe Enterprise & Public",
        "region_key": "europe",
        "region_zh": "欧洲",
        "city": "伦敦",
        "weight": 1.10,
    },
    {
        "key": "southwest_ind",
        "id": "DEPT_SOUTHWEST_IND",
        "name_zh": "美洲行业部",
        "name_en": "Americas Industry",
        "region_key": "north_america",
        "region_zh": "北美",
        "city": "旧金山",
        "weight": 0.95,
    },
    {
        "key": "product_rd",
        "id": "DEPT_PRODUCT_RD",
        "name_zh": "全球产品研发部",
        "name_en": "Global Product & R&D",
        "region_key": "mainland",
        "region_zh": "中国大陆",
        "city": "杭州",
        "weight": 0.85,
    },
    {
        "key": "finance_ops",
        "id": "DEPT_FINANCE_OPS",
        "name_zh": "全球经营财务部",
        "name_en": "Global Finance & Ops",
        "region_key": "north_america",
        "region_zh": "北美",
        "city": "纽约",
        "weight": 0.65,
    },
]

L2_TEAMS = [
    {"key": "east_finance_team", "id": "DEPT_EAST_FINANCE", "l1_key": "east_delivery", "name_zh": "东亚金融交付组", "name_en": "East Asia Finance Delivery", "city": "上海", "region_key": "mainland", "region_zh": "中国大陆"},
    {"key": "east_mfg_team", "id": "DEPT_EAST_MFG", "l1_key": "east_delivery", "name_zh": "日韩澳新制造交付组", "name_en": "JP/KR & ANZ Mfg Delivery", "city": "东京", "region_key": "japan_korea", "region_zh": "日韩"},
    {"key": "south_energy_team", "id": "DEPT_SOUTH_ENERGY", "l1_key": "south_solutions", "name_zh": "东南亚能源方案组", "name_en": "SEA Energy Solutions", "city": "新加坡", "region_key": "southeast_asia", "region_zh": "东南亚"},
    {"key": "south_retail_team", "id": "DEPT_SOUTH_RETAIL", "l1_key": "south_solutions", "name_zh": "中东零售与电网组", "name_en": "MEA Retail & Grid", "city": "迪拜", "region_key": "middle_east_africa", "region_zh": "中东与非洲"},
    {"key": "north_digital_gov", "id": "DEPT_NORTH_DIGIGOV", "l1_key": "north_gov", "name_zh": "西欧公共服务组", "name_en": "Western Europe Public", "city": "阿姆斯特丹", "region_key": "europe", "region_zh": "欧洲"},
    {"key": "north_soe_team", "id": "DEPT_NORTH_SOE", "l1_key": "north_gov", "name_zh": "英德工业金融组", "name_en": "UK & DACH Industrial", "city": "伦敦", "region_key": "europe", "region_zh": "欧洲"},
    {"key": "sw_smart_mfg", "id": "DEPT_SW_MFG", "l1_key": "southwest_ind", "name_zh": "北美云与智造组", "name_en": "North America Cloud & Mfg", "city": "旧金山", "region_key": "north_america", "region_zh": "北美"},
    {"key": "sw_healthcare", "id": "DEPT_SW_HEALTH", "l1_key": "southwest_ind", "name_zh": "拉美医疗与物流组", "name_en": "LATAM Healthcare & Logistics", "city": "圣保罗", "region_key": "latin_america", "region_zh": "拉丁美洲"},
    {"key": "rd_platform_core", "id": "DEPT_RD_PLATFORM", "l1_key": "product_rd", "name_zh": "亚太平台研发组", "name_en": "APAC Platform R&D", "city": "杭州", "region_key": "mainland", "region_zh": "中国大陆"},
    {"key": "rd_data_intel", "id": "DEPT_RD_DATA", "l1_key": "product_rd", "name_zh": "欧美数据智能研发组", "name_en": "EMEA & NA Data R&D", "city": "法兰克福", "region_key": "europe", "region_zh": "欧洲"},
    {"key": "fin_fpna_team", "id": "DEPT_FIN_FPNA", "l1_key": "finance_ops", "name_zh": "美洲全球财经分析组", "name_en": "Global FP&A Operations", "city": "纽约", "region_key": "north_america", "region_zh": "北美"},
    {"key": "fin_compliance", "id": "DEPT_FIN_COMPLIANCE", "l1_key": "finance_ops", "name_zh": "亚太跨境合规核算组", "name_en": "APAC Cross-Border Compliance", "city": "中国香港", "region_key": "hk_macau_tw", "region_zh": "港澳台"},
]

L1_BY_KEY = {d["key"]: d for d in L1_DEPTS}
L2_BY_KEY = {t["key"]: t for t in L2_TEAMS}

# ---------------------------------------------------------------------------
# 24 Fictional Global Bilingual Employees (First 5 = Interactive Personas)
# Every employee has STRICTLY ONE primary_role:
#   'account_manager' | 'delivery_pm' | 'rd_staff' | 'staff'
# Deterministic avatar paths: /avatars/emp_01.webp .. /avatars/emp_24.webp
# ---------------------------------------------------------------------------
EMPLOYEES = [
    # 5 Interactive Personas
    {"id": "np_u01", "name_zh": "林致远", "name_en": "Zhiyuan Lin", "email": "zhiyuan.lin@novapulse.demo", "title_zh": "超级管理员 · 全球经营分析总监", "title_en": "SuperAdmin · VP of Global BI", "l2": "rd_platform_core", "city": "上海", "region_key": "mainland", "primary_role": "rd_staff", "persona_role": "platform_admin"},
    {"id": "np_u02", "name_zh": "苏明月", "name_en": "Mingyue Su", "email": "mingyue.su@novapulse.demo", "title_zh": "亚太大区总监", "title_en": "APAC Regional Director", "l2": "east_finance_team", "city": "上海", "region_key": "mainland", "primary_role": "account_manager", "persona_role": "role_east_director"},
    {"id": "np_u03", "name_zh": "陈景行", "name_en": "Jingxing Chen", "email": "jingxing.chen@novapulse.demo", "title_zh": "东南亚与中东交付经理", "title_en": "SEA & MEA Delivery Manager", "l2": "south_energy_team", "city": "新加坡", "region_key": "southeast_asia", "primary_role": "delivery_pm", "persona_role": "role_project_manager"},
    {"id": "np_u04", "name_zh": "周安宁", "name_en": "Anning Zhou", "email": "anning.zhou@novapulse.demo", "title_zh": "全球高级财务分析师", "title_en": "Global Senior Finance Analyst", "l2": "fin_fpna_team", "city": "纽约", "region_key": "north_america", "primary_role": "staff", "persona_role": "role_finance_analyst"},
    {"id": "np_u05", "name_zh": "顾晓禾", "name_en": "Xiaohe Gu", "email": "xiaohe.gu@novapulse.demo", "title_zh": "美洲行业运营专员（受限访客）", "title_en": "Americas Operations Specialist (Viewer)", "l2": "sw_smart_mfg", "city": "旧金山", "region_key": "north_america", "primary_role": "staff", "persona_role": "role_restricted_viewer"},
    # 19 Additional Global Fictional Team Members across all 6 global departments & 5 macro regions
    {"id": "np_u06", "name_zh": "沈知行", "name_en": "Zhixing Shen", "email": "zhixing.shen@novapulse.demo", "title_zh": "东亚金融交付项目经理", "title_en": "East Asia Finance Delivery PM", "l2": "east_finance_team", "city": "上海", "region_key": "mainland", "primary_role": "delivery_pm"},
    {"id": "np_u07", "name_zh": "佐藤健太", "name_en": "Kenta Sato", "email": "kenta.sato@novapulse.demo", "title_zh": "日韩制造交付经理", "title_en": "Japan & Korea Mfg Delivery Lead", "l2": "east_mfg_team", "city": "东京", "region_key": "japan_korea", "primary_role": "delivery_pm"},
    {"id": "np_u08", "name_zh": "Liam Cooper", "name_en": "Liam Cooper", "email": "liam.cooper@novapulse.demo", "title_zh": "澳新行业客户总监", "title_en": "ANZ Industry Account Director", "l2": "east_mfg_team", "city": "悉尼", "region_key": "oceania", "primary_role": "account_manager"},
    {"id": "np_u09", "name_zh": "江晚晴", "name_en": "Wanqing Jiang", "email": "wanqing.jiang@novapulse.demo", "title_zh": "东南亚方案客户总监", "title_en": "SEA Solutions Account Director", "l2": "south_energy_team", "city": "新加坡", "region_key": "southeast_asia", "primary_role": "account_manager"},
    {"id": "np_u10", "name_zh": "Omar Al-Mansoor", "name_en": "Omar Al-Mansoor", "email": "omar.almansoor@novapulse.demo", "title_zh": "中东零售客户经理", "title_en": "MEA Retail Account Manager", "l2": "south_retail_team", "city": "迪拜", "region_key": "middle_east_africa", "primary_role": "account_manager"},
    {"id": "np_u11", "name_zh": "Tariq Al-Harbi", "name_en": "Tariq Al-Harbi", "email": "tariq.alharbi@novapulse.demo", "title_zh": "中东交付项目经理", "title_en": "MEA Delivery PM", "l2": "south_retail_team", "city": "利雅得", "region_key": "middle_east_africa", "primary_role": "delivery_pm"},
    {"id": "np_u12", "name_zh": "Sophie Laurent", "name_en": "Sophie Laurent", "email": "sophie.laurent@novapulse.demo", "title_zh": "西欧公共服务业务总监", "title_en": "Western Europe Public Director", "l2": "north_digital_gov", "city": "巴黎", "region_key": "europe", "primary_role": "account_manager"},
    {"id": "np_u13", "name_zh": "Bram van Dijk", "name_en": "Bram van Dijk", "email": "bram.vandijk@novapulse.demo", "title_zh": "西欧公共服务项目经理", "title_en": "Western Europe Public PM", "l2": "north_digital_gov", "city": "阿姆斯特丹", "region_key": "europe", "primary_role": "delivery_pm"},
    {"id": "np_u14", "name_zh": "Claire Bennett", "name_en": "Claire Bennett", "email": "claire.bennett@novapulse.demo", "title_zh": "英国企业大客户经理", "title_en": "UK Enterprise Account Manager", "l2": "north_soe_team", "city": "伦敦", "region_key": "europe", "primary_role": "account_manager"},
    {"id": "np_u15", "name_zh": "Lukas Weber", "name_en": "Lukas Weber", "email": "lukas.weber@novapulse.demo", "title_zh": "德语区交付项目经理", "title_en": "DACH Delivery PM", "l2": "north_soe_team", "city": "法兰克福", "region_key": "europe", "primary_role": "delivery_pm"},
    {"id": "np_u16", "name_zh": "Marcus Vance", "name_en": "Marcus Vance", "email": "marcus.vance@novapulse.demo", "title_zh": "北美行业客户总监", "title_en": "North America Account Director", "l2": "sw_smart_mfg", "city": "旧金山", "region_key": "north_america", "primary_role": "account_manager"},
    {"id": "np_u17", "name_zh": "Hannah Brooks", "name_en": "Hannah Brooks", "email": "hannah.brooks@novapulse.demo", "title_zh": "北美智造项目经理", "title_en": "North America Smart Mfg PM", "l2": "sw_smart_mfg", "city": "纽约", "region_key": "north_america", "primary_role": "delivery_pm"},
    {"id": "np_u18", "name_zh": "Rafael Silva", "name_en": "Rafael Silva", "email": "rafael.silva@novapulse.demo", "title_zh": "拉美医疗客户经理", "title_en": "LATAM Healthcare Account Manager", "l2": "sw_healthcare", "city": "圣保罗", "region_key": "latin_america", "primary_role": "account_manager"},
    {"id": "np_u19", "name_zh": "Sofia Herrera", "name_en": "Sofia Herrera", "email": "sofia.herrera@novapulse.demo", "title_zh": "拉美交付项目经理", "title_en": "LATAM Delivery PM", "l2": "sw_healthcare", "city": "墨西哥城", "region_key": "latin_america", "primary_role": "delivery_pm"},
    {"id": "np_u20", "name_zh": "叶云深", "name_en": "Yunshen Ye", "email": "yunshen.ye@novapulse.demo", "title_zh": "亚太平台架构首席工程师", "title_en": "APAC Principal Platform Architect", "l2": "rd_platform_core", "city": "杭州", "region_key": "mainland", "primary_role": "rd_staff"},
    {"id": "np_u21", "name_zh": "Elena Rossi", "name_en": "Elena Rossi", "email": "elena.rossi@novapulse.demo", "title_zh": "欧洲数据智能研发负责人", "title_en": "Europe Data Intelligence Lead", "l2": "rd_data_intel", "city": "法兰克福", "region_key": "europe", "primary_role": "rd_staff"},
    {"id": "np_u22", "name_zh": "David Morales", "name_en": "David Morales", "email": "david.morales@novapulse.demo", "title_zh": "全球预算评审专员", "title_en": "Global Budget Review Specialist", "l2": "fin_fpna_team", "city": "纽约", "region_key": "north_america", "primary_role": "staff"},
    {"id": "np_u23", "name_zh": "傅嘉禾", "name_en": "Jiahe Fu", "email": "jiahe.fu@novapulse.demo", "title_zh": "亚太跨境合规客户经理", "title_en": "APAC Compliance Account Lead", "l2": "fin_compliance", "city": "中国香港", "region_key": "hk_macau_tw", "primary_role": "account_manager"},
    {"id": "np_u24", "name_zh": "杜临风", "name_en": "Linfeng Du", "email": "linfeng.du@novapulse.demo", "title_zh": "跨境财务核算项目经理", "title_en": "Cross-Border Finance PM", "l2": "fin_compliance", "city": "中国香港", "region_key": "hk_macau_tw", "primary_role": "delivery_pm"},
]

# ---------------------------------------------------------------------------
# 18 Fictional Global Enterprise Clients across APAC, NA, Europe, MEA, LATAM
# Strictly aligned with each L1/L2 department's global footprint
# ---------------------------------------------------------------------------
CLIENTS = [
    {"name": "沧澜智造集团", "industry": "智能制造", "l1": "east_delivery", "l2": "east_finance_team", "city": "上海", "region_key": "mainland", "region_zh": "中国大陆"},
    {"name": "星岚东京电子", "industry": "集成电路", "l1": "east_delivery", "l2": "east_mfg_team", "city": "东京", "region_key": "japan_korea", "region_zh": "日韩"},
    {"name": "南十字矿业数据", "industry": "能源资源", "l1": "east_delivery", "l2": "east_mfg_team", "city": "悉尼", "region_key": "oceania", "region_zh": "大洋洲"},
    {"name": "海湾航运互联", "industry": "航运物流", "l1": "south_solutions", "l2": "south_energy_team", "city": "新加坡", "region_key": "southeast_asia", "region_zh": "东南亚"},
    {"name": "星禾吉隆坡零售", "industry": "连锁零售", "l1": "south_solutions", "l2": "south_energy_team", "city": "吉隆坡", "region_key": "southeast_asia", "region_zh": "东南亚"},
    {"name": "沙海清洁能源控股", "industry": "清洁能源", "l1": "south_solutions", "l2": "south_retail_team", "city": "迪拜", "region_key": "middle_east_africa", "region_zh": "中东与非洲"},
    {"name": "晨曦利雅得电网", "industry": "智慧电网", "l1": "south_solutions", "l2": "south_retail_team", "city": "利雅得", "region_key": "middle_east_africa", "region_zh": "中东与非洲"},
    {"name": "塞纳数字政务中心", "industry": "智慧政务", "l1": "north_gov", "l2": "north_digital_gov", "city": "巴黎", "region_key": "europe", "region_zh": "欧洲"},
    {"name": "北海港口物流集团", "industry": "港口物流", "l1": "north_gov", "l2": "north_digital_gov", "city": "阿姆斯特丹", "region_key": "europe", "region_zh": "欧洲"},
    {"name": "泰晤士金融基础设施", "industry": "金融服务", "l1": "north_gov", "l2": "north_soe_team", "city": "伦敦", "region_key": "europe", "region_zh": "欧洲"},
    {"name": "莱茵工业精密系统", "industry": "工业制造", "l1": "north_gov", "l2": "north_soe_team", "city": "法兰克福", "region_key": "europe", "region_zh": "欧洲"},
    {"name": "金门云端智算科技", "industry": "云计算", "l1": "southwest_ind", "l2": "sw_smart_mfg", "city": "旧金山", "region_key": "north_america", "region_zh": "北美"},
    {"name": "哈德逊数字金融", "industry": "金融科技", "l1": "southwest_ind", "l2": "sw_smart_mfg", "city": "纽约", "region_key": "north_america", "region_zh": "北美"},
    {"name": "安第斯智慧医疗网络", "industry": "医疗健康", "l1": "southwest_ind", "l2": "sw_healthcare", "city": "圣保罗", "region_key": "latin_america", "region_zh": "拉丁美洲"},
    {"name": "阿兹特克新能源物流", "industry": "现代物流", "l1": "southwest_ind", "l2": "sw_healthcare", "city": "墨西哥城", "region_key": "latin_america", "region_zh": "拉丁美洲"},
    {"name": "海岳云数科技", "industry": "云计算", "l1": "product_rd", "l2": "rd_platform_core", "city": "杭州", "region_key": "mainland", "region_zh": "中国大陆"},
    {"name": "多伦多量子风控实验室", "industry": "AI风控", "l1": "product_rd", "l2": "rd_data_intel", "city": "多伦多", "region_key": "north_america", "region_zh": "北美"},
    {"name": "嘉禾跨境结算集团", "industry": "跨境金融", "l1": "finance_ops", "l2": "fin_compliance", "city": "中国香港", "region_key": "hk_macau_tw", "region_zh": "港澳台"},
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
    {
        "key": "in_progress",
        "code": "STAGE_IN_PROGRESS",
        "bucket": "in_progress",
        "group": "active_delivery",
        "zh": "执行中",
        "en": "In Progress",
        "active": True,
        "completed": False,
        "risk": False,
        "milestone": "核心模块联调",
        "from_zh": "立项筹备",
        "to_zh": "执行中",
        "from_en": "Kickoff Prep",
        "to_en": "In Progress",
    },
    {
        "key": "initial_acceptance",
        "code": "STAGE_INITIAL_ACCEPTANCE",
        "bucket": "in_progress",
        "group": "active_delivery",
        "zh": "已初验",
        "en": "Initial Acceptance",
        "active": True,
        "completed": False,
        "risk": False,
        "milestone": "初验评审通过",
        "from_zh": "执行中",
        "to_zh": "初验通过",
        "from_en": "In Progress",
        "to_en": "Initial Acceptance",
    },
    {
        "key": "pending_final_acceptance",
        "code": "STAGE_PENDING_FINAL",
        "bucket": "in_progress",
        "group": "active_delivery",
        "zh": "待终验",
        "en": "Pending Final Acceptance",
        "active": True,
        "completed": False,
        "risk": False,
        "milestone": "终验材料归档",
        "from_zh": "初验中",
        "to_zh": "待终验",
        "from_en": "Initial Review",
        "to_en": "Pending Final Acceptance",
    },
    {
        "key": "ongoing_service",
        "code": "STAGE_ONGOING_SERVICE",
        "bucket": "ongoing_service",
        "group": "service_maintenance",
        "zh": "持续服务",
        "en": "Ongoing Service",
        "active": True,
        "completed": False,
        "risk": False,
        "milestone": "季度巡检交付",
        "from_zh": "终验通过",
        "to_zh": "持续服务",
        "from_en": "Final Acceptance",
        "to_en": "Ongoing Service",
    },
    {
        "key": "maintenance_contract",
        "code": "STAGE_MAINTENANCE",
        "bucket": "ongoing_service",
        "group": "service_maintenance",
        "zh": "维保合同",
        "en": "Maintenance Contract",
        "active": True,
        "completed": False,
        "risk": False,
        "milestone": "年度运维续签",
        "from_zh": "持续服务",
        "to_zh": "维保续签",
        "from_en": "Ongoing Service",
        "to_en": "Maintenance",
    },
    {
        "key": "completed",
        "code": "STAGE_COMPLETED",
        "bucket": "ongoing_service",
        "group": "completed",
        "zh": "已完工",
        "en": "Completed",
        "active": False,
        "completed": True,
        "risk": False,
        "milestone": "终验签收结项",
        "from_zh": "初验中",
        "to_zh": "终验通过",
        "from_en": "Initial Review",
        "to_en": "Final Acceptance",
    },
    {
        "key": "not_started",
        "code": "STAGE_NOT_STARTED",
        "bucket": "not_started",
        "group": "pre_delivery",
        "zh": "未启动",
        "en": "Not Started",
        "active": False,
        "completed": False,
        "risk": False,
        "milestone": "项目启动会筹备",
        "from_zh": "合同归档",
        "to_zh": "待启动",
        "from_en": "Contract Archived",
        "to_en": "Not Started",
    },
    {
        "key": "no_contract_delivery",
        "code": "STAGE_NO_CONTRACT_DELIVERY",
        "bucket": "in_progress",
        "group": "active_delivery",
        "zh": "无合同交付",
        "en": "Early Entry Delivery",
        "active": True,
        "completed": False,
        "risk": True,
        "milestone": "提前进场交付",
        "from_zh": "商机立项",
        "to_zh": "无合同进场",
        "from_en": "Opportunity",
        "to_en": "Early Entry Delivery",
    },
    {
        "key": "on_hold",
        "code": "STAGE_ON_HOLD",
        "bucket": "on_hold",
        "group": "at_risk_hold",
        "zh": "挂起",
        "en": "On Hold",
        "active": False,
        "completed": False,
        "risk": True,
        "milestone": "需求变更暂停",
        "from_zh": "执行中",
        "to_zh": "挂起",
        "from_en": "In Progress",
        "to_en": "On Hold",
    },
    {
        "key": "terminated",
        "code": "STAGE_TERMINATED",
        "bucket": "terminated",
        "group": "closed_terminated",
        "zh": "终止",
        "en": "Terminated",
        "active": False,
        "completed": True,
        "risk": True,
        "milestone": "协议终止清算",
        "from_zh": "挂起",
        "to_zh": "协议终止",
        "from_en": "On Hold",
        "to_en": "Terminated",
    },
]

EXPENSE_TYPES = [
    ("EXP_LABOR_COST", "用工成本 / 离职补偿金", "labor", "exp_labor", "用工成本", 0.44),
    ("EXP_REIMB_DOMESTIC", "员工报销（差旅与跨境）", "employee_reimb", "exp_reimb", "费用报销", 0.16),
    ("EXP_PROJ_PROC", "项目采购 / 采购03", "project_procurement", "exp_proc", "项目采购", 0.18),
    ("EXP_OUTSOURCE_CN_Q2PLUS", "全球交付外包（Q2+）", "outsource_cn_q2plus", "exp_outsource", "技术外包", 0.14),
    ("EXP_RD_WORKHOUR", "研发工时成本", "rd_manhour", "exp_tax_amort", "研发工时", 0.08),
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
        avatar_path = f"/avatars/emp_{idx + 1:02d}.webp"
        roles = ["platform_admin"] if emp.get("persona_role") == "platform_admin" else ["platform_user"]
        users.append({
            "userId": emp["id"],
            "displayName": emp["name_zh"],
            "name": emp["name_zh"],
            "nameEn": emp["name_en"],
            "email": emp["email"],
            "jobTitle": emp["title_zh"],
            "jobTitleEn": emp["title_en"],
            "avatarUrl": avatar_path,
            "city": emp["city"],
            "regionKey": emp["region_key"],
            "primaryRole": emp["primary_role"],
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
                "avatarUrl": avatar_path,
                "city": emp["city"],
                "regionKey": emp["region_key"],
                "primaryRole": emp["primary_role"],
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
        "anchorDate": ANCHOR_DATE_STR,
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


def pack_bootstrap_table(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Pack rows as compact columnar table {cols, rows} for ultra-fast <200ms bootstrap."""
    if not rows:
        return {"cols": [], "rows": []}
    cols = [k for k in rows[0].keys() if k != "_search_doc"]
    packed_rows = [[row.get(k, None) for k in cols] for row in rows]
    return {"cols": cols, "rows": packed_rows}


def main() -> None:
    rng = random.Random(SEED)
    directory = build_directory()

    # Map strictly single-role managers & PMs per L2, L1, and region for geographic coherence
    managers_by_l1: dict[str, list[dict[str, Any]]] = defaultdict(list)
    pms_by_l1: dict[str, list[dict[str, Any]]] = defaultdict(list)
    managers_by_l2: dict[str, list[dict[str, Any]]] = defaultdict(list)
    pms_by_l2: dict[str, list[dict[str, Any]]] = defaultdict(list)
    managers_by_region: dict[str, list[dict[str, Any]]] = defaultdict(list)
    pms_by_region: dict[str, list[dict[str, Any]]] = defaultdict(list)
    emps_by_l1: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for emp in EMPLOYEES:
        l2_key = emp["l2"]
        l1_key = L2_BY_KEY[l2_key]["l1_key"]
        emps_by_l1[l1_key].append(emp)
        if emp["primary_role"] == "account_manager":
            managers_by_l1[l1_key].append(emp)
            managers_by_l2[l2_key].append(emp)
            managers_by_region[emp["region_key"]].append(emp)
        elif emp["primary_role"] == "delivery_pm":
            pms_by_l1[l1_key].append(emp)
            pms_by_l2[l2_key].append(emp)
            pms_by_region[emp["region_key"]].append(emp)

    all_account_managers = [e for e in EMPLOYEES if e["primary_role"] == "account_manager"]
    all_delivery_pms = [e for e in EMPLOYEES if e["primary_role"] == "delivery_pm"]
    # -----------------------------------------------------------------------
    # 1. Generate 36 Fictional Global Projects + Budget Reviews + Milestones
    # -----------------------------------------------------------------------
    projects_rows: list[dict[str, Any]] = []
    project_board_rows: list[dict[str, Any]] = []
    budget_review_rows: list[dict[str, Any]] = []
    milestone_rows: list[dict[str, Any]] = []

    reviewers = [e for e in EMPLOYEES if L2_BY_KEY[e["l2"]]["l1_key"] == "finance_ops" and e["primary_role"] == "staff"]
    stage_weights = [9, 5, 4, 5, 3, 4, 2, 2, 1, 1]  # Sums to 36

    stage_pool: list[dict[str, Any]] = []
    for st, cnt in zip(STAGES, stage_weights):
        stage_pool.extend([st] * cnt)
    rng.shuffle(stage_pool)

    for idx in range(36):
        client = CLIENTS[idx % len(CLIENTS)]
        l1_key = client["l1"]
        l1 = L1_BY_KEY[l1_key]
        l2_key = client["l2"]
        l2 = L2_BY_KEY[l2_key]

        # Always assign strictly single-role AM and strictly single-role PM matching L2 -> L1 -> client region
        mgr_pool = (
            managers_by_l2[l2_key]
            or managers_by_l1[l1_key]
            or managers_by_region[client["region_key"]]
            or all_account_managers
        )
        pm_pool = (
            pms_by_l2[l2_key]
            or pms_by_l1[l1_key]
            or pms_by_region[client["region_key"]]
            or all_delivery_pms
        )
        mgr = mgr_pool[idx % len(mgr_pool)]
        pm = pm_pool[idx % len(pm_pool)]
        stage = stage_pool[idx]

        prj_id = f"NP-PRJ-{idx + 1:03d}"
        contract_no = f"NP-2026-{idx + 101:04d}"
        tpl = PROJECT_TEMPLATES[idx % len(PROJECT_TEMPLATES)]
        phase = "一期" if idx < 18 else "二期"
        project_name = f"{client['name']}{tpl}（{phase}）"

        base_amt = rng.randint(110, 560) * 10_000 * l1["weight"]
        contract_amount = float(round(base_amt, -3))
        approved_budget = float(round(contract_amount * rng.uniform(0.54, 0.72), -2))

        entry_month = rng.randint(1, 9)
        entry_dt = clamp_date(2026, entry_month, rng.randint(3, 25))
        is_early = stage["key"] == "no_contract_delivery"
        contract_status = "待签约" if is_early else ("已归档" if stage["key"] != "not_started" else "审批中")
        archived_dt = None if is_early or stage["key"] == "not_started" else (entry_dt + timedelta(days=rng.randint(8, 24)))
        if archived_dt and archived_dt > REFERENCE_DATE:
            archived_dt = REFERENCE_DATE - timedelta(days=rng.randint(2, 10))

        # Place recent milestones close to REFERENCE_DATE so Activities shows rich recent transitions
        if idx < 12:
            milestone_dt = REFERENCE_DATE - timedelta(days=idx % 6)
        else:
            milestone_dt = min(REFERENCE_DATE, entry_dt + timedelta(days=rng.randint(28, 125)))
        acceptance_dt = milestone_dt if stage["completed"] else None

        review_status = "通过" if idx % 6 != 0 else ("条件通过" if idx % 12 == 0 else "评审中")
        opp_status = "赢单" if not is_early else "商务推进"
        tag = "战略客户" if contract_amount >= 3_500_000 else ("重点交付" if stage["active"] else "常态维保")

        of = org_fields(l1_key, l2_key)
        search_doc = (
            f"{prj_id} {contract_no} {project_name} {client['name']} "
            f"{l1['name_zh']} {l2['name_zh']} {client['region_zh']} {client['city']} "
            f"{mgr['name_zh']} {pm['name_zh']} {stage['zh']}"
        )

        proj_row = {
            "source_id": f"src_prj_{idx + 1:03d}",
            "project_id": prj_id,
            "contract_no": contract_no,
            "project_name": project_name,
            "client_name": client["name"],
            "dept_name": l1["name_zh"],
            "dept_key": l1_key,
            **of,
            "region": client["region_zh"],
            "region_key": client["region_key"],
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
            "region": client["region_zh"],
            "region_key": client["region_key"],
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
            "region": client["region_zh"],
            "region_key": client["region_key"],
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
            "milestone": f"{stage['from_zh']} → {stage['to_zh']} · {stage['milestone']}",
            "from_status": stage["from_zh"],
            "to_status": stage["to_zh"],
            "from_status_en": stage["from_en"],
            "to_status_en": stage["to_en"],
            "is_demo_data": True,
        })

    # -----------------------------------------------------------------------
    # 2. Generate Multi-Month Global Collections & Expenses (Reconciled & Lean)
    # -----------------------------------------------------------------------
    collections_rows: list[dict[str, Any]] = []
    expenses_rows: list[dict[str, Any]] = []
    ledger_rows: list[dict[str, Any]] = []

    coll_seq = 1
    exp_seq = 1

    for proj in projects_rows:
        l1_key = proj["dept_key"]
        l1 = L1_BY_KEY[l1_key]
        l2_key = next(t["key"] for t in L2_TEAMS if t["id"] == proj["l2_dept_id"])
        of = org_fields(l1_key, l2_key)
        entry_dt = date.fromisoformat(proj["entry_date"])
        num_installments = rng.randint(3, 4)
        remaining = proj["contract_amount"]
        for k in range(num_installments):
            share = rng.uniform(0.20, 0.30) if k < num_installments - 1 else 0.22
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
            status_kind = "active" if is_actual else "in_transit"
            cf_code = "COLL_ACTUAL" if is_actual else "COLL_PLANNED_YEAR"
            cf_item = "实际回款" if is_actual else "年内有效回款计划"
            included = is_actual
            risk = "低风险" if is_actual else rng.choice(["低风险", "中风险", "高风险"])
            src_id = f"NP-COL-{coll_seq:05d}"
            vch_no = f"VCH-C-2026-{coll_seq:05d}"
            coll_seq += 1

            note = f"{proj['client_name']}（{proj['city']}）第{k + 1}期里程碑回款"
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
                "_search_doc": f"{src_id} {vch_no} {proj['contract_no']} {proj['project_name']} {proj['client_name']} {proj['city']} {l1['name_zh']} {cf_item}",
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
                    "_search_doc": f"{src_id} {proj['contract_no']} {proj['client_name']} {proj['city']} {l1['name_zh']} {cf_item}",
                })

    # Ensure REFERENCE_DATE (today anchor) has rich global activity across all 6 departments
    # and all 5 macro regions (APAC, North America, Europe, Middle East, LATAM)
    seen_today_projs: set[str] = set()
    today_featured_projects: list[dict[str, Any]] = []
    # Pick 1 project per L1 dept + ensure every macro region is represented on today
    for l1 in L1_DEPTS:
        match = next((p for p in projects_rows if p["dept_key"] == l1["key"] and p["project_id"] not in seen_today_projs), None)
        if match:
            seen_today_projs.add(match["project_id"])
            today_featured_projects.append(match)
    for target_region in ("north_america", "europe", "southeast_asia", "middle_east_africa", "latin_america", "japan_korea", "oceania"):
        match = next((p for p in projects_rows if p["region_key"] == target_region and p["project_id"] not in seen_today_projs), None)
        if match:
            seen_today_projs.add(match["project_id"])
            today_featured_projects.append(match)

    for proj in today_featured_projects:
        l1 = L1_BY_KEY[proj["dept_key"]]
        l2_key = next(t["key"] for t in L2_TEAMS if t["id"] == proj["l2_dept_id"])
        of = org_fields(l1["key"], l2_key)
        amt = float(round(rng.uniform(240_000, 720_000) * l1["weight"], 2))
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
            "note": f"{proj['client_name']}（{proj['city']}）里程碑验收款到账",
            "is_demo_data": True,
            "_search_doc": f"{src_id} {vch_no} {proj['contract_no']} {proj['project_name']} {proj['client_name']} {proj['city']} {l1['name_zh']} 实际回款",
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
            "_search_doc": f"{src_id} {proj['contract_no']} {proj['client_name']} {proj['city']} {l1['name_zh']} 实际回款",
        })

    # Expenses across all 12 months x 6 departments x 5 expense categories (360 lean rows)
    for month_idx, biz_month in enumerate(MONTHS, start=1):
        for l1 in L1_DEPTS:
            l1_key = l1["key"]
            l2_list = [t for t in L2_TEAMS if t["l1_key"] == l1_key]
            l1_projs = [p for p in projects_rows if p["dept_key"] == l1_key]
            dept_emps = emps_by_l1[l1_key]
            monthly_budget = 640_000 * l1["weight"] * rng.uniform(0.88, 1.15)

            for cat_idx, (raw_cf_code, raw_cf_item, _raw_web_cat, raw_bucket, raw_exp_cat, share) in enumerate(EXPENSE_TYPES):
                if raw_cf_code == "EXP_RD_WORKHOUR" and l1_key != "product_rd":
                    cf_code = "EXP_OFFICE_AMORT"
                    cf_item = "办公摊销"
                    bucket = "exp_tax_amort"
                    exp_cat = "办公摊销"
                else:
                    cf_code = raw_cf_code
                    cf_item = raw_cf_item
                    bucket = raw_bucket
                    exp_cat = raw_exp_cat

                l2 = l2_list[(month_idx + cat_idx) % len(l2_list)]
                of = org_fields(l1_key, l2["key"])
                if cf_code == "EXP_RD_WORKHOUR":
                    rd_candidates = [e for e in dept_emps if e.get("primary_role") == "rd_staff"] or dept_emps
                    op = rd_candidates[(month_idx + cat_idx) % len(rd_candidates)]
                else:
                    op = dept_emps[(month_idx + cat_idx) % len(dept_emps)]
                proj = l1_projs[(month_idx + cat_idx) % len(l1_projs)] if l1_projs else None
                amt = float(round(monthly_budget * share * rng.uniform(0.82, 1.18), 2))
                day = 17 if (month_idx == 12 and cat_idx in (0, 2)) else min(26, 4 + cat_idx * 4 + rng.randint(0, 2))
                biz_dt = clamp_date(2026, month_idx, day)
                is_period = (l1_key == "product_rd" and cf_code == "EXP_RD_WORKHOUR" and month_idx % 3 == 0)
                period_rule = "RULE_OPPORTUNITY" if is_period else "NONE"
                attr_dept = "研发期间费用归集" if is_period else l1["name_zh"]
                attr_dept_key = "rd_period_pool" if is_period else l1_key

                src_id = f"NP-EXP-{exp_seq:05d}"
                vch_no = f"VCH-E-2026-{exp_seq:05d}"
                exp_seq += 1

                exp_region_zh = proj["region"] if proj else l2["region_zh"]
                exp_region_key = proj["region_key"] if proj else l2["region_key"]
                exp_city = proj["city"] if proj else l2["city"]

                remark = f"{l2['name_zh']}（{exp_city}）{biz_month} {exp_cat}"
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
                    "region": exp_region_zh,
                    "region_key": exp_region_key,
                    "city": exp_city,
                    "dept_region": "产研大区" if l1_key == "product_rd" else ("总部职能" if l1_key == "finance_ops" else "全球业务大区"),
                    "user_id": op["id"],
                    "operator_user_id": op["id"],
                    "operator_user_name": op["name_zh"],
                    "contract_no": proj["contract_no"] if proj and cf_code != "EXP_LABOR_COST" else None,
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
                    "_search_doc": f"{src_id} {vch_no} {l1['name_zh']} {l2['name_zh']} {exp_city} {op['name_zh']} {cf_item} {remark}",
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
                    "region": exp_region_zh,
                    "region_key": exp_region_key,
                    "city": exp_city,
                    "user_id": op["id"],
                    "is_period_expense": is_period,
                    "period_rule": period_rule,
                    "amount": amt,
                    "signed_amount": -amt,
                    "contract_no": proj["contract_no"] if proj and cf_code != "EXP_LABOR_COST" else None,
                    "is_demo_data": True,
                    "_search_doc": f"{src_id} {l1['name_zh']} {l2['name_zh']} {exp_city} {op['name_zh']} {cf_item}",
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

    # Account managers monthly rollup (strictly single-role account_manager employees!)
    mgr_rows: list[dict[str, Any]] = []
    mgr_seq = 1
    for biz_month in MONTHS:
        for mgr in all_account_managers:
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
            ("from_status", pa.string()),
            ("to_status", pa.string()),
            ("from_status_en", pa.string()),
            ("to_status_en", pa.string()),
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
        con = duckdb.connect(":memory:")
        cnt = con.execute(f"SELECT COUNT(*) FROM read_parquet('{abs_path.as_posix()}')").fetchone()[0]
        con.close()
        assert cnt == len(rows), f"Row count mismatch for {rel_path}: {cnt} != {len(rows)}"
        artifacts_meta[rel_path] = {
            "path": rel_path,
            "url": f"/showcase-data/{rel_path}",
            **meta,
        }

    # Pre-packaged lightweight columnar JSON bootstrap bundle for <200ms instant first paint
    bootstrap_payload = {
        "schemaVersion": 2,
        "format": "columnar",
        "domainId": "novapulse",
        "dataVersion": DATA_VERSION,
        "anchorDate": ANCHOR_DATE_STR,
        "publishedAt": PUBLISHED_AT,
        "isDemoData": True,
        "tables": {
            "monthlyCube": pack_bootstrap_table(monthly_cube_rows),
            "deptMonthlySummary": pack_bootstrap_table(dept_monthly_rows),
            "dailyCashflowSummary": pack_bootstrap_table(daily_cashflow_rows),
            "projects": pack_bootstrap_table(projects_rows),
            "projectBoard": pack_bootstrap_table(project_board_rows),
            "budgetReviews": pack_bootstrap_table(budget_review_rows),
            "collections": pack_bootstrap_table(collections_rows),
            "expenses": pack_bootstrap_table(expenses_rows),
            "accountManagers": pack_bootstrap_table(mgr_rows),
            "calendarMilestones": pack_bootstrap_table(milestone_rows),
        },
    }

    bootstrap_text = json.dumps(bootstrap_payload, ensure_ascii=False, separators=(",", ":"))
    bootstrap_path = OUT_ROOT / "bootstrap.json"
    bootstrap_path.write_text(bootstrap_text, encoding="utf-8")

    manifest = {
        "schemaVersion": 1,
        "domainId": "novapulse",
        "dataVersion": DATA_VERSION,
        "anchorDate": ANCHOR_DATE_STR,
        "publishedAt": PUBLISHED_AT,
        "isDemoData": True,
        "seed": SEED,
        "bootstrapUrl": "/showcase-data/bootstrap.json",
        "bootstrapBytes": len(bootstrap_text.encode("utf-8")),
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
        f"Generated NovaPulse BI global lakehouse ({DATA_VERSION}): "
        f"{len(artifacts_meta)} Parquet files, {len(projects_rows)} projects, "
        f"{len(CLIENTS)} global clients, {len(EMPLOYEES)} employees, "
        f"{len(collections_rows)} collections, {len(expenses_rows)} expenses, "
        f"bootstrap.json={len(bootstrap_text.encode('utf-8')) // 1024}KB."
    )


if __name__ == "__main__":
    main()
