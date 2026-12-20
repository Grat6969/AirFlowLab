import sys,json,cv2,collections; from build import *; import poly_rules
def dense(jobs,done,name,cols=19,rows=13,px=96):
    from PIL import ImageDraw, ImageFont
    f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',8); n=cols*rows; out=[]
    for k in range(0,len(jobs),n):
        part=jobs[k:k+n]; im=Image.new('RGB',(cols*px,-(-len(part)//cols)*(px+20)),(38,42,52)); g=ImageDraw.Draw(im)
        for i,j in enumerate(part):
            x,y=i%cols*px,i//cols*(px+20); t=cv2.imread(str(OUT/'png'/(j['key']+'.png')),cv2.IMREAD_UNCHANGED)[...,[2,1,0,3]]; q=Image.fromarray(t).resize((px-6,px-6),Image.LANCZOS); im.paste(q,(x+3,y+1),q); s=max(done[j['key']]['size']); g.text((x+2,y+px-5),j['name'][:20],fill=(225,228,235),font=f); g.text((x+2,y+px+5),(f'{s:.2f} m' if s>=.1 else f'{s*100:.1f} cm')+(' '+j['group'][:6]),fill=(150,160,175),font=f)
        p=f'/tmp/look/{name}_{k//n}.jpg'; im.save(p,quality=84); out.append(p)
    print(out)
if __name__=='__main__':
    done=json.load(open(OUT/'poly.json')); seen={'people','animals','monsters','cars'}; jobs=[dict(key='pf-'+i['id'],name=i['name'],group=i['group']) for i in poly_rules.items() if i['group'] not in seen]; jobs.sort(key=lambda j:j['group']); dense(jobs,done,'d')
