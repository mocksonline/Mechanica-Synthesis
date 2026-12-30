import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const modes={trim:"裁切",backing:"起脊",press:"压平"};
const arch={ear_plate:"单面耳板连接",side_drilled:"型材侧钻连接"};
const grip={fdm:"打印手轮握持环",stock:"外购手轮"};
const zhStatus={prototype_pass:"原型检查通过",prototype_geometry_failed:"原型几何检查未通过",geometry_infeasible:"几何无可行解",planned:"规划通过（未生成实体）",infeasible:"无可行解",invalid:"输入无效",pass:"通过",fail:"未通过",estimate:"估算",true:"通过",false:"未通过"};
const costNames={
 "Two stock profiles":"两根主型材","Saw cuts":"型材锯切","Guide strips":"平直导条","Threaded rods":"夹紧螺杆","Nuts and washers":"螺母与垫圈","Support pair":"支承横梁","Plough hardware":"书刨标准五金","Plough carrier stock":"书刨滑块毛坯",
 "Plough drill operations":"书刨滑块钻孔","Plough fixture setup":"书刨钻孔装夹","Backing inserts":"起脊斜肩夹板","Press plates":"压书板","Manual assembly":"人工装配","Four simple ear plates":"四块耳板毛坯","Plate through holes on one face":"耳板单面贯穿孔","Plate batch one-face setup":"耳板共享装夹","Plate machining setup":"耳板共享装夹",
 "T-slot fastener sets":"T槽紧固件","Profile side drilling":"型材侧面钻孔","Profile side setup (shared orientation)":"型材侧面共享装夹","Profile side setup":"型材侧面共享装夹",
 "Book plough blade":"书刨刀片（外购）","Feed handwheel metal core":"进给手轮金属芯","Stock handwheel grip":"外购手轮握持环","FDM material":"打印耗材","FDM machine time":"打印机器耗时","FDM postprocessing":"打印后处理"
};
const checkNames={
 "Feature and setup policy":"加工特征及装夹规则","Machining feature manifest coverage":"加工特征清单与已生成实体对应检查","Trim travel interval":"裁切行程与余量检查","Rod / workpiece interval":"螺杆与书芯间隔检查","Support / hanging book interval":"支撑件与悬垂书芯间隔检查",
 "Book width / usable jaw height":"书芯宽度与有效夹梁高度检查", "Backing shoulder tangent geometry":"起脊夹板切线与凸出几何检查","Clamp span":"夹紧开口范围","Approximate jaw deflection":"夹梁挠度简化估算","Additive manufacturing policy":"增材制造规则检查"
};
const reasonNames={
 BOOK_HEIGHT:"夹梁高度不足或压板低于底面",FEATURE_NOT_ALLOWED:"型材侧面加工特征超过允许数量",FEATURE_FORBIDDEN:"制造工艺未在白名单内",CUSTOM_PLATE_NOT_ALLOWED:"禁止加工所需的非标平板",SETUP_LIMIT:"装夹方向超过工艺约束",SETUP_DIRECTION_LIMIT:"单个零件的独立加工方向过多",SETUP_BATCH_LIMIT:"总加工装夹批次超限",ESTIMATED_STIFFNESS:"夹梁估算挠度超过上限",COST_LIMIT:"示例成本超过预算",ROD_WORKPIECE_INTERFERENCE:"螺杆侵入书芯包络",BACKING_GAP:"夹板及书芯厚度超过开口",SUPPORT_KEEP_OUT:"支承部件侵入书芯包络",B_REP_INTERFERENCE:"实体干涉检查失败",MODE_GAP:"工作模式要求的开口超限",UNSUPPORTED_FEATURE:"未注册的制造特征",FEATURE_STOCK_MISMATCH:"工艺与毛坯类型不匹配",FEATURE_PARAMETERS:"加工参数不合法",MISSING_PRICE:"缺少报价参数",FDM_NOT_ALLOWED:"未允许打印制造",FDM_MATERIAL_NOT_ALLOWED:"所选打印材料未获许可",FDM_LOAD_BEARING:"禁止将打印件用于主承力路径",FDM_PARAMETER_ERROR:"打印参数无效",INVALID_MANUFACTURING_POLICY:"制造规则参数无效"
};
const limitations=[
 "工程原型，仅用于评审；型材价格和截面属性是示例假设而非供应商实际数据。",
 "仅完成名义运动和简化梁刚度核对；制造前仍需验证载荷、紧固、材料、护罩、实际公差和加工条件。",
 "全部成本为可编辑的示范估算，不是商家报价。",
 "型材T槽截面和力学属性是简化模型，须替换为供应商核准数据。",
 "本版未验证材料与接触有限元、螺栓预紧或带公差的真实装配路径。",
 "实体重叠仅在报告列出的离散姿态检查。区间检查适用于已声明的简单包络，不意味着任意连续运动或制造公差下无碰撞。",
 "书芯是参考体，螺纹细节简化；刨刀为外购件位置示意，实际型号与接口尚待确认。",
 "未校核实际刀具固定方式、紧固件完整采购清单、护罩和操作安全、供应商尺寸、扳手空间、途中装配可达性或载荷。不得直接用于生产。"
];
const detailKeys={book_bottom_mm:"实体书芯底部标高（毫米）",expected_bottom_mm:"预期书芯底部标高（毫米）",book_width_mm:"书芯宽度（毫米）",jaw_height_mm:"夹梁高度（毫米）",bench_z_mm:"桌面标高（毫米）",base_z_mm:"夹梁底面标高（毫米）",trim_bottom_mm:"裁切书芯底部标高（毫米）",backing_bottom_mm:"起脊书芯底部标高（毫米）",press_bottom_mm:"压平书芯底部标高（毫米）",press_pad_bottom_mm:"压板底部标高（毫米）",book_clearance_above_base_mm:"书芯距夹梁底部最小净空（毫米）",book_clearance_above_bench_mm:"书芯距桌面最小净空（毫米）",required_clearance_mm:"要求净空（毫米）",adequate:"高度满足要求",status:"状态",detail:"详细信息",name:"名称",required:"要求数值",allowed:"允许数值",available_each_end_mm:"两端预留量（毫米）",required_each_end_mm:"要求预留量（毫米）",clearance_mm:"净间隙（毫米）",max_gap:"最大开口（毫米）",mm:"实际值（毫米）",limit_mm:"限值（毫米）",method:"方法",pose:"姿态",mode:"工作模式",gap:"开口（毫米）",travel:"行程（毫米）",feed:"进给（毫米）",count:"检查次数",broadphase:"包围盒检查",booleanTests:"实体布尔运算",hits:"干涉项",invalid:"无效实体",unknown:"未知特征",mismatches:"不一致项",expectedCount:"预期特征项",actualCount:"生成特征项",a:"零件一",b:"零件二",part:"零件",volume_mm3:"重叠体积（立方毫米）",volume:"体积",estimate_mm:"估算（毫米）",max_mm:"最大值（毫米）",estimate:"估算值",limit:"限制值",max:"最大值",radius_mm:"目标圆弧半径（毫米）",sag_mm:"书脊弓高（毫米）",tangent_angle_deg:"切线角度（度）",slope:"斜率",inner_rise_mm:"内侧夹板突出量（毫米）",outer_rise_mm:"外侧夹板突出量（毫米）",preform_exposure_mm:"书芯外露量（毫米）",meaning:"说明",expected:"预期数量",actual:"实际数量",feature:"特征编号",error:"错误",code:"错误编号",message:"原因",normal:"加工方向",normals:"加工方向列表",op:"工艺",stock:"毛坯类型",rate:"计费项",setup:"装夹项",process:"工艺",stage:"阶段",material:"材料",quantity:"数量",margin_mm:"余量（毫米）",mass_g:"质量（克）",minutes:"分钟"};
const textMap={
 "Candidate selected from finite catalog under declared policy.":"已在有限候选库中按规定工艺筛选出方案。",
 "No feasible candidate.":"所有候选均未通过约束。",
 "simply supported beam, illustrative catalog inertia, excludes joint compliance":"简支梁近似计算，采用示范截面惯性矩，不包括连接件柔度。",
 "Nominal target arc tangent at raised jaw tip; the preform is lifted above that by shoulder allowance.":"名义圆脊目标与抬高的夹板顶尖相切；加工中的书芯再向外露出肩位余量。"
};
function chinesePart(s){if(typeof s!=="string")return s;return s.replace(/\bleft\b/g,"左侧").replace(/\bright\b/g,"右侧").replace(/\btrim\b/g,"裁切").replace(/\bbacking\b/g,"起脊").replace(/\bpress\b/g,"压平");}
const status=s=>zhStatus[String(s)]??"未评定";
function humanCheck(n){
 if(n?.startsWith("Actual book height: "))return "实体书芯底部净空检查："+(modes[n.split(": ")[1]]??"未知模式");
 if(checkNames[n])return checkNames[n];
 if(n?.startsWith("Nominal B-rep: "))return "名义姿态实体干涉："+(modes[n.split(": ")[1]]??"未知模式");
 if(n?.startsWith("Sampled B-rep: "))return "采样姿态实体干涉："+(modes[n.split(": ")[1]]??"未知模式");
 return "其他工程检查";
}
function candidateLabel(c){return c?c.profile+"型材 · "+(arch[c.architecture]??"未知连接方案")+(c.grip_route?" · "+(grip[c.grip_route]??"未知手轮路线"):""):"未选定";}
const get=(dir,f)=>existsSync(join(dir,f))?JSON.parse(readFileSync(join(dir,f),"utf8")):null;
function detailZH(value,names,key=""){
 if(Array.isArray(value))return value.map(v=>detailZH(v,names,key));
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[detailKeys[k]??k,detailZH(v,names,k)]));
 if(typeof value==="string"){
  if(names[value])return names[value];if(modes[value])return modes[value];
  if(zhStatus[value])return status(value);if(textMap[value])return textMap[value];
  if(reasonNames[value])return reasonNames[value];
  if(["a","b","part","feature"].includes(key))return chinesePart(value);
  if(["normal","normals","op","stock","material","process","rate","setup","code"].includes(key))return value; // Stable technical tokens only, no English prose.
  if(/^[a-zA-Z0-9._+\-]+$/.test(value))return value;
  return "详细机器数据见原始报告";
 }
 return value;
}
export function localizeReport(dir){
 const raw=get(dir,"report.json");if(!raw)throw Error("report.json missing");
 const names={};for(const path of ["scene.json","backing/scene.json","press/scene.json"]){let s=get(dir,path);for(const p of s?.parts??[])names[p.id]=chinesePart(p.name);}
 const local={...raw,selected:raw.selected?{...raw.selected,label:candidateLabel(raw.selected),architecture_zh:arch[raw.selected.architecture]??"未知连接方案"}:null,
 candidates:(raw.candidates??[]).map(c=>({...c,label:candidateLabel(c),reasons:(c.reasons??[]).map(r=>typeof r==="object"?{...r,message:reasonNames[r.code]??"候选未满足工程约束",details_zh:detailZH(r,names)}:"候选未满足工程约束")})),
 costs:(raw.costs??[]).map(c=>({...c,name:costNames[c.name]??"其他加工费用"})),
 checks:(raw.checks??[]).map(c=>({...c,name:humanCheck(c.name),detail:detailZH(c.detail,names)})),
 limitations,currency:"人民币",error:raw.error?{message:"输入或编译错误，具体机器诊断见原始报告"}:null};
 writeFileSync(join(dir,"report.zh.json"),JSON.stringify(local,null,2)+"\n");
 const sim=get(dir,"simulation.json"),tol=get(dir,"tolerances.json");
 let md=["# Mechanica Synthesis 工程验收报告","","**当前结论："+status(raw.status)+"，不代表生产认证。**","","## 一、方案及成本","",local.selected?"选定："+local.selected.label+"；示例估算 ¥"+local.selected.total_cost:"无可行方案。","","| 候选方案 | 估算成本（元） | 结果 |","|---|---:|---|",...local.candidates.map(c=>"| "+c.label+" | "+c.total_cost+" | "+(c.accepted?"可接受":c.reasons.map(r=>r.message??r).join("；"))+" |"),"","## 二、工程检查","",...(raw.selected?.height?["书芯宽度 "+raw.selected.height.book_width_mm+" 毫米；夹梁高度 "+raw.selected.height.jaw_height_mm+" 毫米；书芯距夹梁底面最小净空 "+raw.selected.height.book_clearance_above_base_mm+" 毫米，距桌面最小净空 "+raw.selected.height.book_clearance_above_bench_mm+" 毫米。",""]:[]),"| 检查 | 结果 |","|---|---|",...local.checks.map(c=>"| "+c.name+" | "+status(c.status)+" |"),"","## 三、成本明细","","| 项目 | 估算金额（元） |","|---|---:|",...local.costs.map(c=>"| "+c.name+" | "+c.cost+" |"),"","## 四、运动干涉仿真",""];
 if(sim){md.push("结论："+status(sim.status)+"。共"+sim.samples.length+"个离散姿态；未采样区域不视为已验证。","","| 模式 | 开口（毫米） | 行程（毫米） | 进给（毫米） | 检查结果 |","|---|---:|---:|---:|---|",...sim.samples.map(s=>"| "+modes[s.mode]+" | "+s.pose.gap+" | "+s.pose.travel+" | "+s.pose.feed+" | "+status(s.status)+" |"))}else md.push("尚未执行第二阶段运动仿真。");
 md.push("","## 五、简化公差链检查","");
 if(tol){const fNames={clamp:"夹紧螺杆配合",guide:"书刨光轴配合",screw:"进给丝杆配合"};md.push("结论："+status(tol.status)+"。输入均为假定误差预算，不是实测数据。","","| 配合 | 最坏径向余隙（毫米） | 最低要求（毫米） | 结果 |","|---|---:|---:|---|",...tol.fits.map(f=>"| "+fNames[f.id]+" | "+f.residual+" | "+f.input.minClearance+" | "+status(f.status)+" |"),"","导轨最坏高差："+tol.plane.worstStep+"毫米，限值："+tol.plane.input.maxStep+"毫米。"+status(tol.plane.status)+"。");
 if(tol.monteCarlo)md.push("固定种子随机试算："+tol.monteCarlo.failures+" / "+tol.monteCarlo.draws+" 次超出阈值。该统计不能覆盖最坏情况。");
 }else md.push("尚未执行公差仿真。");
 md.push("","## 六、适用限制","",...limitations.map(t=>"- "+t),"","原始机器可读验收报告保留完整字段、检查数据和错误编号；中文报告仅用于人工审阅。");
 writeFileSync(join(dir,"report.zh.md"),md.join("\n")+"\n");
 return local;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){localizeReport(resolve(process.argv[2]??"out"));console.log("中文验收报告已生成");}
