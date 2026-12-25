# -*- coding: utf-8 -*-
"""แปลงไฟล์ .blend เป็นชุดข้อมูลเว็บ: house.glb + lightmap + พื้นผิว
blender -b --enable-autoexec <file.blend> -P export_web.py -- <outdir> <step: tex|geo|bake> [size] [samples]"""
import bpy, sys, os, json, math, time, random
import numpy as np
a = sys.argv[sys.argv.index("--") + 1:]; OUT, STEP = a[0].replace("\\", "/") + "/", a[1]; SIZE = int(a[2]) if len(a) > 2 else 4096; SPP = int(a[3]) if len(a) > 3 else 128
sc = bpy.context.scene; T = bpy.data.texts["house_tools.py"].as_module(); T0 = time.time()
def log(*x): print("WEB", round(time.time() - T0), *x, flush=True)
sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences
for dt in ("OPTIX", "HIP", "ONEAPI"):
    try: pr.compute_device_type = dt; pr.get_devices(); ds = [d for d in pr.devices if d.type == dt]
    except Exception: ds = []
    if ds:
        for d in pr.devices: d.use = d.type == dt
        sc.cycles.device = "GPU"; log("gpu", dt, [d.name for d in ds]); break
C = bpy.data.collections; vl = bpy.context.view_layer
def sel(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    vl.objects.active = obs[0]
def save(arr, path, fmt="PNG"):
    h, w = arr.shape[:2]; im = bpy.data.images.new("_o", w, h, alpha=False); im.colorspace_settings.name = "Non-Color"; px = np.ones((h, w, 4), np.float32); px[..., :3] = arr[..., :3]; im.pixels.foreach_set(px.ravel()); im.filepath_raw = path; im.file_format = fmt; im.save(); bpy.data.images.remove(im)
def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)

if STEP == "tex":
    J = {}; N = 1024
    S = {  # id: (วัสดุ, ขนาด x, y (ม.), เกลี่ยรอยต่อ x, y, roughness map)
        "f3": ("พื้น 3 แกรนิโต้ 24x24 ผิวเรียบ", 2.4, 2.4, 0, 0, 1), "f2": ("พื้น 2 แกรนิโต้ 24x24 ผิวหยาบ", 2.4, 2.4, 0, 0, 0), "f4": ("พื้น 4 กระเบื้องเคลือบ 8x8", 1.6, 1.6, 0, 0, 1), "w2": ("ผนัง 2 กระเบื้องเคลือบ 12x18", 1.8, 1.8, 0, 0, 1),
        "fwood": ("ตัวเลือกพื้น ลามิเนตไม้โอ๊ค", 2.4, 1.52, 1, 0, 0), "fmarble": ("ตัวเลือกพื้น หินอ่อนขาว", 3.2, 3.2, 0, 0, 0), "brick": ("ผนังก่ออิฐโชว์แนว", 1.76, 1.68, 0, 0, 0), "siding": ("ไม้ฝาผนังส่วนบน", 3.0, 1.2, 1, 0, 0), "slat": ("ไม้ระแนง", 2, 1, 1, 1, 0),
        "soffit": ("ฝ้าชายคาไม้ระแนง", 1.0, 3.0, 0, 1, 0), "oak": ("ไม้โอ๊ค", 2, 1, 1, 1, 0), "walnut": ("ไม้วอลนัท", 2, 1, 1, 1, 0), "oakv": ("ไม้โอ๊ค ลายตั้ง", 1, 2, 1, 1, 0), "walv": ("ไม้วอลนัท ลายตั้ง", 1, 2, 1, 1, 0), "stone": ("ท็อปหินแกรนิต", .8, .8, 1, 1, 0),
        "fabric": ("ผ้าโซฟา", .25, .25, 1, 1, 0), "rug": ("พรม", .6, .6, 1, 1, 0), "pave": ("ลานคอนกรีตพิมพ์ลาย", 4, 4, 0, 0, 0), "conc": ("คอนกรีต", 4, 4, 1, 1, 0), "asph": ("ถนนลาดยาง", 5, 5, 1, 1, 0), "grass": ("สนามหญ้า", 5, 5, 1, 1, 0), "bark": ("เปลือกไม้", .8, .8, 1, 1, 0), "plaster": ("สีผนังภายนอก", 1, 1, 1, 1, 0), "art": ("ภาพแขวน", 1.3, 1.3, 0, 0, 0)}
    for c in C: c.hide_render = True
    col = C.new("_tex"); sc.collection.children.link(col); sc.cycles.samples = 16; sc.cycles.use_denoising = False
    for k, (mn, sx, sy, fx, fy, ro) in S.items():
        mg = .15; ex, ey = sx * (1 + mg * fx), sy * (1 + mg * fy); nx, ny = round(N * (1 + mg * fx)), round(N * (1 + mg * fy))
        me = bpy.data.meshes.new("p"); me.from_pydata([(0, 0, 0), (ex, 0, 0), (ex, ey, 0), (0, ey, 0)], [], [(0, 1, 2, 3)]); uv = me.uv_layers.new(name="UVMap"); lm = me.uv_layers.new(name="B")
        for i, p in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[i].uv = (p[0] * ex, p[1] * ey); lm.data[i].uv = p
        lm.active = True; uv.active_render = True; o = bpy.data.objects.new("p", me); col.objects.link(o); m = bpy.data.materials[mn]; me.materials.append(m); nt = m.node_tree; n = nt.nodes.new("ShaderNodeTexImage"); sel([o]); res = {}
        for ty in ["DIFFUSE", "NORMAL"] + (["ROUGHNESS"] if ro else []):
            im = bpy.data.images.new("b", nx, ny, float_buffer=True); im.colorspace_settings.name = "Non-Color" if ty != "DIFFUSE" else "Linear Rec.709"; n.image = im; nt.nodes.active = n
            for q in nt.nodes: q.select = q == n
            kw = {"pass_filter": {"COLOR"}} if ty == "DIFFUSE" else {}
            bpy.ops.object.bake(type=ty, margin=0, **kw); A = np.empty(nx * ny * 4, np.float32); im.pixels.foreach_get(A); A = A.reshape(ny, nx, 4)[..., :3]
            if fx: w = nx - N; t = np.linspace(0, 1, w)[None, :, None]; A[:, :w] = A[:, :w] * t + A[:, N:N + w] * (1 - t); A = A[:, :N]
            if fy: w = ny - N; t = np.linspace(0, 1, w)[:, None, None]; A[:w] = A[:w] * t + A[N:N + w] * (1 - t); A = A[:N]
            res[ty] = A; bpy.data.images.remove(im)
        nt.nodes.remove(n); bpy.data.objects.remove(o); save(srgb(res["DIFFUSE"]), OUT + k + "_c.png"); save(res["NORMAL"], OUT + k + "_n.png")
        if ro: save(res["ROUGHNESS"], OUT + k + "_r.png")
        J[k] = {"mat": mn, "size": [sx, sy], "rough": bool(ro), "avg": [float(v) for v in res["DIFFUSE"].mean((0, 1))]}; log("tex", k)
    json.dump(J, open(OUT + "textures.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1); sys.exit()

if STEP == "geo":
    T.set_preset("DAY"); SKIP = {"สนามหญ้า", "กอหญ้า (ต้นแบบ)"}
    def static(names, extra=lambda o: True): return [o for n in names for o in C[n].objects if o.type == "MESH" and o.name not in SKIP and "hb_kind" not in o and extra(o)]
    sid = lambda o: "ผนังไม้ฝาเหนือคาน" in o.name
    G = {"shell": static(["02 เสาและคาน", "03 พื้น", "04 ผนัง"]), "ceiling": static(["07 ฝ้าเพดาน"], lambda o: "เฉลียง" not in o.name) + static(["13 ไฟฟ้าและแอร์"], lambda o: o.location.z > 3.4 and o.location.y > 2),
         "furniture": static(["10 สุขภัณฑ์", "11 ครัว", "12 เฟอร์นิเจอร์"]) + static(["13 ไฟฟ้าและแอร์"], lambda o: o.location.z <= 3.4 or "แอร์" in o.name),
         "exterior": static(["05 ผนังตกแต่งภายนอก"], lambda o: not sid(o)) + static(["01 ฐานรากและคานคอดิน"], lambda o: "F1" not in o.name), "roof": static(["09 หลังคา"]) + static(["05 ผนังตกแต่งภายนอก"], sid) + static(["07 ฝ้าเพดาน"], lambda o: "เฉลียง" in o.name) + static(["13 ไฟฟ้าและแอร์"], lambda o: o.location.z > 3.4 and o.location.y <= 2),
         "openings": static(["06 ประตูหน้าต่าง"]), "site": static(["15 บริเวณบ้าน"], lambda o: o.name not in ("พื้นที่ข้างเคียง", "ทางสาธารณะ", "ไหล่ทาง"))}
    col = C.new("WEB"); sc.collection.children.link(col); vl.update(); dg = bpy.context.evaluated_depsgraph_get()
    def flat(o, nm):
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); n = bpy.data.objects.new(nm, me); n.matrix_world = o.matrix_world.copy(); col.objects.link(n)
        if o.name.startswith("ผ้าม่าน"):   # ผืนซ้าย/ขวาวนจุดกลับกัน หันหน้าผ้าเข้าห้อง (-Y) ให้หมดก่อนอบแสง
            import bmesh
            bm = bmesh.new(); bm.from_mesh(me); cu = [f for f in bm.faces if me.materials[f.material_index].name == "ผ้าม่าน"]
            for sg in (-1, 1):
                fs = [f for f in cu if f.calc_center_median().x * sg > 0]
                if sum(f.normal.y * f.calc_area() for f in fs) > 0: bmesh.ops.reverse_faces(bm, faces=fs)
            bm.to_mesh(me); bm.free()
        return n
    done = {}
    for g, obs in G.items():
        new = [flat(o, g) for o in dict.fromkeys(obs)]; sel(new); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); bpy.ops.object.join(); o = vl.objects.active; o.name = g; o.data.name = g; done[g] = o; log("join", g, len(new), len(o.data.polygons))
    leaves = []
    for i, o in enumerate(sorted((o for o in C["06 ประตูหน้าต่าง"].objects if "hb_kind" in o), key=lambda o: o.name)):
        n = flat(o, f"leaf_{i:02d}"); n["kind"] = o["hb_kind"]; n["amount"] = float(o["hb_amount"]); n["open"] = int(o.get("hb_open", 0)); n["label"] = o.name.replace("บานประตู ", "ประตู").replace("บานเลื่อน ", "หน้าต่าง").replace("บาน ", "หน้าต่าง"); n["door"] = int("ประตู" in T.top(o).name)
        if o["hb_kind"] == "slide": d = o.matrix_world.to_3x3().col[0]; n["axis"] = [d.x, d.y]
        leaves.append(n)
    ATL = {"in": [done["shell"], done["ceiling"]], "fu": [done["furniture"]], "ex": [done["exterior"], done["roof"], done["openings"], *leaves], "si": [done["site"]]}
    for k, obs in ATL.items():
        for o in obs:
            me = o.data
            for u in [u for u in me.uv_layers if u.name != "UVMap"]: me.uv_layers.remove(u)
            l = me.uv_layers.new(name="LM"); me.uv_layers.active = me.uv_layers["LM"]; me.uv_layers["UVMap"].active_render = True; o["atlas"] = k
        sel(obs); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0, area_weight=0, correct_aspect=False, scale_to_bounds=False); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=.0009 if k != "fu" else .0007, shape_method="AABB")
        bpy.ops.object.mode_set(mode="OBJECT"); u = np.concatenate([np.array([d.uv[:] for d in o.data.uv_layers["LM"].data]) for o in obs]); log("uv", k, u.min(0), u.max(0))
    # ต้นไม้: เมชต้นแบบ + ตำแหน่ง
    veg = {}; names = {}
    for o in C["16 ต้นไม้และหญ้า"].objects:
        if o.name in SKIP: continue
        key = names.setdefault(o.data.name, f"veg_{len(names)}")
        if key not in veg: n = bpy.data.objects.new(key, o.data.copy()); col.objects.link(n); veg[key] = {"name": o.name, "items": []}
        veg[key]["items"].append([round(v, 3) for v in (*o.location, o.rotation_euler.z, o.scale.x)])
    big = max((o for o in col.objects if o.name.startswith("veg_")), key=lambda o: len(o.data.polygons)); me = big.data; rnd = random.Random(1); vs, fs, mi = [], [], []
    for p in me.polygons:   # ต้นไม้ไกล ลดจำนวนใบ
        lf = me.materials[p.material_index].name == "ใบไม้"
        if lf and rnd.random() > .055: continue
        c = p.center; k = len(vs); vs += [tuple(c + (me.vertices[i].co - c) * (3.6 if lf else 1)) for i in p.vertices]; fs.append(tuple(range(k, len(vs)))); mi.append(p.material_index)
    lo = bpy.data.meshes.new("veg_far"); lo.from_pydata(vs, [], fs)
    for m in me.materials: lo.materials.append(m)
    lo.polygons.foreach_set("material_index", mi); col.objects.link(bpy.data.objects.new("veg_far", lo))
    json.dump({"veg": veg, "mats": {m.name: {"rough": next((n.inputs["Roughness"].default_value for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), .5), "metal": next((n.inputs["Metallic"].default_value for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), 0), "color": list(m.node_tree.nodes["HB_COLOR"].outputs[0].default_value)[:3]} for m in bpy.data.materials if m.node_tree and "HB_COLOR" in m.node_tree.nodes}}, open(OUT + "scene.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    sel(list(col.objects))
    bpy.ops.export_scene.gltf(filepath=OUT + "house.glb", export_format="GLB", use_selection=True, export_apply=False, export_extras=True, export_materials="EXPORT", export_image_format="NONE", export_yup=True, export_animations=False, export_texcoords=True, export_normals=True, export_tangents=False)
    log("glb", os.path.getsize(OUT + "house.glb") / 1e6)
    # เตรียมไฟล์สำหรับอบแสง: ซ่อนต้นฉบับ เหลือ WEB + ต้นไม้
    for n in list(G) and ["01 ฐานรากและคานคอดิน", "02 เสาและคาน", "03 พื้น", "04 ผนัง", "05 ผนังตกแต่งภายนอก", "06 ประตูหน้าต่าง", "07 ฝ้าเพดาน", "08 โครงหลังคา", "09 หลังคา", "10 สุขภัณฑ์", "11 ครัว", "12 เฟอร์นิเจอร์", "13 ไฟฟ้าและแอร์", "14 เหล็กดัด", "15 บริเวณบ้าน"]: C[n].hide_render = True
    C["15 บริเวณบ้าน"].hide_render = False
    for o in C["15 บริเวณบ้าน"].objects: o.hide_render = o.name not in ("พื้นที่ข้างเคียง", "ทางสาธารณะ", "ไหล่ทาง")
    for o in col.objects:
        if o.name.startswith("veg_"): o.hide_render = True
    bpy.data.objects["สนามหญ้า"].modifiers.clear(); bpy.data.objects["สนามหญ้า"].hide_render = True; bpy.data.objects["กอหญ้า (ต้นแบบ)"].hide_render = True
    for m in bpy.data.materials:
        if m.node_tree:
            for n in [n for n in m.node_tree.nodes if n.type == "BUMP"]: m.node_tree.nodes.remove(n)
    for o in bpy.data.objects:
        if o.type == "LIGHT_PROBE": o.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=OUT + "bake.blend", copy=True); log("saved")

if STEP == "bake":
    ATL = {}
    for o in C["WEB"].objects:
        if "atlas" in o: ATL.setdefault(o["atlas"], []).append(o)
    sc.cycles.samples = SPP; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 8; sc.cycles.diffuse_bounces = 6; sc.cycles.transparent_max_bounces = 16; sc.cycles.sample_clamp_indirect = 8; sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False; sc.cycles.blur_glossy = 1
    for k, obs in ATL.items():   # รวมเป็นชิ้นเดียวต่อ atlas อบครั้งเดียวจบ
        if len(obs) > 1: sel(obs); bpy.ops.object.join(); ATL[k] = [vl.objects.active]
    gl = bpy.data.materials["กระจกใสสีเขียว 6 มม."].node_tree; tr = gl.nodes.new("ShaderNodeBsdfTransparent"); tr.inputs[0].default_value = (.84, .92, .88, 1)   # กระจกต้องยอมให้แสงผ่านตอนอบ
    gl.links.new(tr.outputs[0], next(n for n in gl.nodes if n.type == "OUTPUT_MATERIAL").inputs[0])
    sun = bpy.data.objects["ดวงอาทิตย์"]; imgs = [m.node_tree for m in bpy.data.materials if m.node_tree]; nodes = []
    for nt in imgs: n = nt.nodes.new("ShaderNodeTexImage"); nt.nodes.active = n; nodes.append(n)
    only = a[4].split(",") if len(a) > 4 else ["DAY", "EVE", "NIGHT"]; atl = a[5].split(",") if len(a) > 5 else list(ATL)
    for ps in only:
        T.set_preset(ps)
        for o in bpy.data.objects:
            if o.type == "LIGHT_PROBE": o.hide_render = True
        for k in atl:
            sz = SIZE if k in ("in", "ex") else SIZE // 2; im = bpy.data.images.new("lm", sz, sz, float_buffer=True); im.colorspace_settings.name = "Linear Rec.709"
            for n in nodes: n.image = im
            tot = 0; passes = [({"DIRECT", "INDIRECT"}, True)] if ps == "NIGHT" else [({"DIRECT"}, True), ({"INDIRECT"}, False)]
            for pf, hide in passes:   # แดดตรงจะคำนวณสดบนเว็บ จึงตัดออกจาก lightmap
                sun.hide_render = hide; sel(ATL[k]); bpy.ops.object.bake(type="DIFFUSE", pass_filter=pf, margin=8, margin_type="EXTEND", use_clear=True); A = np.empty(sz * sz * 4, np.float32); im.pixels.foreach_get(A); tot = tot + A.reshape(sz, sz, 4)[..., :3]
            log("bake", ps, k, "p50/99/max", *[round(float(v), 3) for v in np.percentile(tot, (50, 99, 99.9))]); np.save(OUT + f"lm_{ps}_{k}.npy", tot.astype(np.float16)); bpy.data.images.remove(im)

if STEP == "sky":   # ท้องฟ้า equirect ของแต่ละช่วงเวลา
    for c in C: c.hide_render = True
    cd = bpy.data.cameras.new("pano"); cd.type = "PANO"; cd.panorama_type = "EQUIRECTANGULAR"; co = bpy.data.objects.new("pano", cd); sc.collection.objects.link(co); co.rotation_euler = (math.pi / 2, 0, 0); co.location = (0, 0, 2); sc.camera = co
    sc.cycles.samples = 16; sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 2048, 1024, 100; sc.render.film_transparent = False; sc.use_nodes = False if hasattr(sc, "use_nodes") else None
    for ps in ("DAY", "EVE", "NIGHT"):
        T.set_preset(ps); sc.render.engine = "CYCLES"; sc.view_settings.view_transform = "Raw"; sc.view_settings.look = "None"; sc.view_settings.exposure = 0
        sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.filepath = OUT + f"sky_{ps}.exr"; bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(OUT + f"sky_{ps}.exr"); A = np.empty(2048 * 1024 * 4, np.float32); im.pixels.foreach_get(A); np.save(OUT + f"sky_{ps}.npy", A.reshape(1024, 2048, 4)[..., :3].astype(np.float16)); log("sky", ps, A.reshape(-1, 4)[:, :3].max(0), A.reshape(1024, 2048, 4)[520, ::512, :3].tolist())

if STEP == "post":   # ลดนอยส์ด้วย OIDN แล้วบีบเป็น WebP (sRGB, หารด้วย range)
    import glob
    DST = a[4].replace("\\", "/") + "/" if len(a) > 4 else OUT; os.makedirs(DST, exist_ok=True); info = {}
    sc.render.engine = "BLENDER_WORKBENCH"; cd = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cd); sc.collection.objects.link(co); sc.camera = co
    for c in C: c.hide_render = True
    sc.view_settings.view_transform = "Raw"; sc.view_settings.look = "None"; sc.view_settings.exposure = 0
    ng = bpy.data.node_groups.new("dn", "CompositorNodeTree"); ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor"); ni = ng.nodes.new("CompositorNodeImage"); nd = ng.nodes.new("CompositorNodeDenoise"); no = ng.nodes.new("NodeGroupOutput"); ng.links.new(ni.outputs[0], nd.inputs[0]); ng.links.new(nd.outputs[0], no.inputs[0]); sc.compositing_node_group = ng; sc.render.use_compositing = True
    def webp(L, rng, path, q):
        h, w = L.shape[:2]; im = bpy.data.images.new("_w", w, h, alpha=False); im.colorspace_settings.name = "Non-Color"; px = np.ones((h, w, 4), np.float32); px[..., :3] = srgb(L / rng); im.pixels.foreach_set(px.ravel()); im.filepath_raw = path; im.file_format = "WEBP"; im.save(quality=q); bpy.data.images.remove(im)
    def grow(b, n):
        for _ in range(n): b = b | np.roll(b, 1, 0) | np.roll(b, -1, 0) | np.roll(b, 1, 1) | np.roll(b, -1, 1)
        return b
    masks = {}
    def hidden(at):   # ผิวที่ถูกบังสนิท (หลังวงกบ ใต้เฟอร์นิเจอร์) และที่ว่างใน atlas = มืดทุกช่วงเวลา, เทียบหลายช่วงเพื่อตัดจุดนอยส์ทิ้ง
        if at not in masks:
            lit = None
            for q in glob.glob(OUT + f"lm_*_{at}.npy"): m = np.load(q).max(2) > 1.5e-3; lit = m if lit is None else lit | m
            masks[at] = grow(~lit, 1) | grow(~grow(lit, 1), 3)
        return masks[at]
    def fill(L, at):   # เติมจากเพื่อนบ้าน กันเส้นดำซึมเข้าขอบ
        ok = ~hidden(at)
        lv = [(L * ok[..., None], ok.astype(np.float32))]
        while lv[-1][1].shape[0] > 4: c, w = lv[-1]; h = w.shape[0] // 2; W = w.reshape(h, 2, h, 2).sum((1, 3)); S = (c * w[..., None]).reshape(h, 2, h, 2, 3).sum((1, 3)); lv.append((S / np.maximum(W, 1e-6)[..., None], np.minimum(W, 1)))
        up = lv[-1][0]
        for c, w in lv[-2::-1]: up = up.repeat(2, 0).repeat(2, 1); up = c * w[..., None] + up * (1 - w[..., None])
        return up
    def half(L): h, w = L.shape[:2]; return L.reshape(h // 2, 2, w // 2, 2, 3).mean((1, 3))
    only = a[5] if len(a) > 5 else ""
    for f in sorted(q for q in glob.glob(OUT + "lm_*.npy") if only in q):
        nm = os.path.basename(f)[:-4]; L = np.load(f).astype(np.float32); s = L.shape[0]; im = bpy.data.images.new("src", s, s, float_buffer=True); im.colorspace_settings.name = "Linear Rec.709"; px = np.ones((s, s, 4), np.float32); px[..., :3] = L; im.pixels.foreach_set(px.ravel()); im.pack(); ni.image = im
        sc.render.resolution_x = sc.render.resolution_y = s; sc.render.resolution_percentage = 100; sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_depth = "32"; sc.render.filepath = OUT + f"_dn{only}.exr"; bpy.ops.render.render(write_still=True)
        o = bpy.data.images.load(OUT + f"_dn{only}.exr", check_existing=False); A = np.empty(s * s * 4, np.float32); o.pixels.foreach_get(A); D = A.reshape(s, s, 4)[..., :3]; bpy.data.images.remove(o); bpy.data.images.remove(im)
        ps = nm.split("_")[1]; rng = {"DAY": 5.0, "EVE": 5.0, "NIGHT": 4.0}[ps]; log(nm, s, "raw-denoised rms", float(np.sqrt(((L - D) ** 2).mean())), "mean", float(L.mean()), float(D.mean())); D = fill(D, nm.split("_")[2]); webp(D, rng, DST + nm + ".webp", 86); webp(half(D), rng, DST + nm + "_m.webp", 84); info[nm] = rng
    for f in sorted(glob.glob(OUT + "sky_*.npy")) if only in ("", "sky") else []:
        nm = os.path.basename(f)[:-4]; L = np.roll(np.load(f).astype(np.float32), -512, axis=1); rng = float(np.percentile(L, 99.95)); webp(L, rng, DST + nm + ".webp", 90); info[nm] = rng
    json.dump(info, open(DST + f"light{only}.json", "w"))   # รันแยก atlas พร้อมกันได้ pack_assets รวมให้; log("done", info)
