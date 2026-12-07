#!/usr/bin/env python3
"""Recover interface artwork from the user-supplied AssetRipper recovery ZIP.

Requires Pillow. Example:
    python tools/recover-interface-art.py /path/to/recovery.zip

Only reads serialized data. Original app code/binaries are never executed.
Existing five wallpapers and browser table card-face PNGs are referenced without
copying them again. This command overwrites only its recovered asset directory,
catalog.js and free-interface-art.json; it does not compile or publish the game.
Existing voiceActors and audioFallbacks catalog fields are preserved; use
recover-baloot-voices.py and package-audio-compat.py to reproduce the audio.
"""
from pathlib import Path
from PIL import Image
import argparse,hashlib,io,json,re,zipfile

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("recovery_zip",type=Path)
parser.add_argument("--project",type=Path,default=Path(__file__).resolve().parents[1])
args=parser.parse_args()
archive=args.recovery_zip
P=args.project.resolve()
M=P/'Assets/WebGLTemplates/Kammelna/Menu'
A=M/'assets'
M.mkdir(parents=True,exist_ok=True)
(P/'RecoveryReports').mkdir(parents=True,exist_ok=True)
PREFIX='recovery/export-pristine/ExportedProject/Assets/'
z=zipfile.ZipFile(archive)
textures={}
for name in z.namelist():
    if name.startswith(PREFIX) and name.endswith('.png.meta'):
        match=re.search(r'^guid: (\w+)',z.read(name).decode('utf-8'),re.M)
        if match:textures[match[1]]=name[:-5]
atlases={}
manifest=[]
def sha(b):return hashlib.sha256(b).hexdigest()
def add(sprite,path):
    source=PREFIX+'Sprite/'+sprite+'.asset'
    data=z.read(source)
    text=data.decode('utf-8')
    texture=re.search(r'    texture: \{fileID: \d+, guid: (\w+)',text)
    rect=re.search(r'    textureRect:\n      serializedVersion: \d+\n      x: ([\d.]+)\n      y: ([\d.]+)\n      width: ([\d.]+)\n      height: ([\d.]+)',text)
    settings=re.search(r'    settingsRaw: (\d+)',text)
    if not (texture and rect and settings) or texture[1] not in textures:
        raise ValueError('Missing sprite geometry/texture: '+source)
    if (int(settings[1])>>2)&15:
        raise ValueError('Unexpected rotated sprite: '+source)
    atlas_path=textures[texture[1]]
    if atlas_path not in atlases:
        atlas_bytes=z.read(atlas_path)
        atlases[atlas_path]=(Image.open(io.BytesIO(atlas_bytes)).convert('RGBA'),sha(atlas_bytes))
    atlas,atlas_hash=atlases[atlas_path]
    x,y,w,h=[int(float(v)) for v in rect.groups()]
    if min(x,y)<0 or min(w,h)<=0 or x+w>atlas.width or y+h>atlas.height:
        raise ValueError('Invalid sprite rectangle: '+source)
    im=atlas.crop((x,atlas.height-y-h,x+w,atlas.height-y))
    borders=re.search(r'  m_Border: \{x: ([\d.]+), y: ([\d.]+), z: ([\d.]+), w: ([\d.]+)\}',text)
    png=io.BytesIO();im.save(png,format='PNG')
    dst=A/'recovered'/path;dst.parent.mkdir(parents=True,exist_ok=True)
    im.save(dst,format='WEBP',lossless=True,method=5,exact=True)
    if Image.open(dst).convert('RGBA').tobytes()!=im.tobytes():
        raise ValueError('Lossless pixel validation failed: '+str(dst))
    manifest.append({'file':'recovered/'+path,'size':[w,h],
      'sourceSprite':source[len(PREFIX):],'sourceSpriteSha256':sha(data),
      'atlas':atlas_path[len(PREFIX):],'atlasSha256':atlas_hash,
      'rectLowerLeft':[x,y,w,h],
      'borderLeftBottomRightTop':[float(v) for v in borders.groups()] if borders else None,
      'pngCropSha256':sha(png.getvalue()),'sha256':sha(dst.read_bytes()),
      'rgbaPixelSha256':sha(im.tobytes()),
      'encoding':'lossless WebP; exact RGBA pixel comparison verified'})
    return 'recovered/'+path
ui_names={
 'settingsPanel':'brown_panel','sectionTab':'white_notch_3','sectionFooter':'white_notch_6','sectionInset':'brown_alpha_deep_7',
 'tabStart':'white_notch_4','tabEnd':'white_notch_5','darkTab':'darkBrown_gradient_notch_4','toggleOn':'toggle_on','toggleOff':'toggle_off',
 'settings':'settings','sound':'volume_brown','music':'music_brown','help':'book','archive':'savedReplay_brown','replayLogo':'Kammelna_replay_logo_0',
 'backArrow':'arrow_darkGrey','check':'radio_button_checkmark_brown','camera':'camera','gallery':'image_black',
 'button':'white_brownBorder_button_6_0','smallButton':'white_brownBorder_button_4_0','greenButton':'green_button_10_0','redButton':'red_button_3_0','close':'x_white_2','closeBrown':'x_brown',
 'greenTab':'green_notch','redTab':'red_notch','medalFirst':'1st_gold','medalSecond':'2nd_silver','medalThird':'3rd_bronz',
 'podiumFirst':'brown_goldenBorders_panel','podiumSecond':'brown_silverBorders_panel','podiumThird':'brown_bronzBorders_panel',
 'podiumFirstHeader':'white_goldenBorders_panel','podiumSecondHeader':'white_silverBorders_panel','podiumThirdHeader':'white_bronzBorders_panel',
 'rankingPanel':'brown_invertedGloss_22pt_panel_0','rankingRow':'white_15pt_panel','rankingNotch':'brown_notch',
 'avatarGold':'avatar_border_golden_panel','avatarSilver':'avatar_border_silver_panel','avatarBronze':'avatar_border_bronz_panel',
}
for n in range(1,7):
 ui_names['rank'+str(n)]='rank_'+str(n)+('_Big' if n==2 else '_big')
 ui_names['rankRim'+str(n)]='rank_'+str(n)+'_circular_rim'
ui={key:add(sprite,'ui/'+re.sub(r'(?<!^)(?=[A-Z])','-',key).lower()+'.webp') for key,sprite in ui_names.items()}
card_backs=[]
for id,name,sprite in [('classic','كملنا','cardback_default'),('ornate-blue','الزخرفة الزرقاء','cardback_ft_lv1'),('ornate-gold','الزخرفة الذهبية','cardback_ft_lv2')]:
 card_backs.append(dict(id=id,name=name,image=add(sprite,'card-backs/'+id+'.webp'),free=True))
wallpapers=[]
for id,name in [('classic','الطاولة الأصلية'),('majlis','المجلس'),('bait-shaar','بيت الشعر'),('garden','الحديقة'),('abha','جبال أبها')]:
 wallpapers.append(dict(id=id,name=name,portrait='wallpapers/'+id+'-phone.png',landscape='wallpapers/'+id+'-tablet.png',thumb='wallpapers/'+id+'-thumb.webp',free=True))
for id,name,lv in [('train-red','القطار الأحمر',1),('train-gold','القطار الذهبي',2)]:
 s='defaultRoomTheme_FT_LV'+str(lv)+'_theme'
 portrait=add(s,'wallpapers/'+id+'-phone.webp');landscape=add(s+'_tablet','wallpapers/'+id+'-tablet.webp')
 thumb='recovered/wallpapers/'+id+'-thumb.webp'
 im=Image.open(A/portrait).convert('RGBA');im.thumbnail((240,380),Image.Resampling.LANCZOS);im.save(A/thumb,format='WEBP',lossless=True,method=5,exact=True)
 manifest.append({'file':thumb,'derivedFrom':portrait,'method':'LANCZOS thumbnail for catalog, original composition unchanged','size':list(im.size),'sha256':sha((A/thumb).read_bytes())})
 wallpapers.append(dict(id=id,name=name,portrait=portrait,landscape=landscape,thumb=thumb,free=True))
patterns=[dict(id='none',name='بدون نمط',image='',free=True)]
for id,name,sprite in [('suits','رموز الورق','suits_pattern_dark_brown_0'),('cream','نمط كريمي','pattern_privatechat_0'),('bronze','برونزي','bronze_mini_profile_panel'),('silver','فضي','silver_mini_profile_panel'),('gold','ذهبي','gold_mini_profile_panel'),('platinum','أزرق معدني','platnium_mini_profile_panel')]:
 patterns.append(dict(id=id,name=name,image=add(sprite,'patterns/'+id+'.webp'),free=True))
avatars=[dict(id='default',name='الصورة الافتراضية',image='avatar-default.png',free=True)]
for n in [1,2,3]:avatars.append(dict(id='avatar'+str(n),name='شخصية '+str(n),image=add('avatar'+str(n),'avatars/avatar'+str(n)+'.webp'),free=True))
# New port labels are decorative, never descriptions of earned rank or wins.
titles=[dict(id='none',name='بدون لقب',free=True),dict(id='baloot-fan',name='محب البلوت',free=True),dict(id='good-company',name='راعي السوالف',free=True),dict(id='friend',name='رفيق الجلسة',free=True),dict(id='calm',name='رايق',free=True)]
cards={s+r:'table/cards/'+s+r+'.png' for s in ['s','h','c','d'] for r in ['7','8','9','10','j','q','k','a']}
catalog=dict(schemaVersion=1,wallpapers=wallpapers,cardBacks=card_backs,patterns=patterns,avatars=avatars,titles=titles,ui=ui,cards=cards)
art_catalog_counts={k:len(v) for k,v in catalog.items() if isinstance(v,(dict,list))}
if (M/'catalog.js').exists():
    previous=re.search(r'window\.KammelnaCatalog\s*=\s*(\{.*\});',(M/'catalog.js').read_text(encoding='utf-8'),re.S)
    if not previous:
        raise ValueError('Cannot preserve fields from an unrecognized existing catalog')
    previous_catalog=json.loads(previous[1])
    for field in ['voiceActors','audioFallbacks']:
        if field in previous_catalog:
            catalog[field]=previous_catalog[field]
(M/'catalog.js').write_text('(function () {\n  "use strict";\n  // All catalog entries are available permanently in this independent port.\n  window.KammelnaCatalog = '+json.dumps(catalog,ensure_ascii=False,indent=2)+';\n}());\n',encoding='utf-8')
report={'schemaVersion':1,'sourceArchive':archive.name,'sourceArchiveBytes':archive.stat().st_size,'sourceArchiveSha256':sha(archive.read_bytes()),'method':'Original exported sprite records resolved to original atlas GUIDs; lower-left sprite rectangles cropped unchanged, then losslessly encoded as WebP. All packaged WebP files round-trip to identical RGBA pixels. No screenshot pixels used.','assets':manifest,'catalogCounts':art_catalog_counts,'naming':{'verifiedSpriteNames':'Internal source sprite names and hashes preserved in every asset record. Existing five wallpaper labels retained.','descriptiveDisplayLabels':'The two train themes and ornate card backs have descriptive Arabic labels authored for the port, not claimed original store item names. Patterns likewise describe the recovered motif or metallic color.','authoredCosmeticTitles':'Five free text title options authored for this port, not recovered original titles or earned achievements.'},'evidence':{'cardBackStore':'Sprites/Sprite Stores/Cards Backs Sprites.asset contains DefaultCardback, FastTrackLevel1, FastTrackLevel2 only. 64 Sprite/cardback_default*.asset entries are pixel-identical.','settingsScene':'Scenes/Phone/07 Settings.unity','settingsTabletScene':'Scenes/Tablet/07T Settings.unity','rankingPrefab':'Prefabs/UI/Popups/Leaderboard/Ranking Leaderboard.prefab','profilePrefab':'Prefabs/Features/Settings/Edit Profile Popup - Full.prefab'},'limitations':['User screenshot premium lion, tiger, jersey and other paid card-back images are not present in this recovered export.','User screenshot yacht, plane, caravan, office and other paid room backgrounds are not present in this recovered export.','The five specific patterned profile swatches in IMG_0266 are not present as recovered local art; available original motifs and metallic panels are used instead.','Original rank plates are source art for displaying rank; they do not grant wins, ranking points or league achievements.','The browser table card-face PNGs are managed separately by the table asset packaging tool; catalog paths refer to those supplied project resources.'],'existingAssets':['Five preexisting original wallpapers and default avatar retain their earlier asset provenance; they are referenced without duplicate copies.']}
(P/'RecoveryReports/free-interface-art.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'newAssets':len(manifest),'bytes':sum((A/r['file']).stat().st_size for r in manifest),'counts':report['catalogCounts']},ensure_ascii=False))
