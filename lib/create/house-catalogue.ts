const theatre="https://ndaoan-house.genial-wasp-1417.chatgpt.site/";
const titles=[
 "Last Crossing","Violet Hour","Undertow",
 ...Array.from({length:20},(_,i)=>"Study "+String(i+1).padStart(2,"0")),
 "Gold lettering","DKLN cut","Six seconds","Lyric edit","Floral","Gold introduction","Type study","The gown","Portrait edit","Mobile cut","Cover study","Line by line","Performance","One minute","Gilded","Two scenes","Visualizer","On the beat",
 "Dance I","Dance II","Dance III","Rose room I","Rose room II","Lip sync","Stage I","Stage II"
];
export const houseFilms=titles.map((alt,i)=>({
 alt,src:theatre+i+".jpg",href:theatre+"#ch"+(i+1),
 group:i<3?"Shorts":i<23?"Film studies":i<41?"Yaw Laa Taan":"Rehearsals",
 copy:i<3?["A harbour at dusk. A single sail crosses the last light.","A pulse of violet light moves through a star field.","Waves of jade and gold follow a bass line."][i]:i<23?"May Lècor · Camera study "+(i-2):i<41?"May Lècor · Yaw Laa Taan · Cut "+(i-22):"May Lècor · Performance notebook"
}));
export const campaignFrames=[
 {src:"/templates/maylecor/yaw-laa-taan-cover.png",alt:"Yaw Laa Taan",group:"Artwork",copy:"Single artwork · May Lècor",href:"https://www.maylecor.com/music"},
 {src:houseFilms[26].src,alt:"The lyric cut",group:"Motion",copy:"Gold lettering and performance · 40 seconds",href:houseFilms[26].href},
 {src:"/templates/maylecor/press-photoshoot.png",alt:"May Lècor",group:"Portraits",copy:"Artist portrait · Press enquiries",href:"https://www.maylecor.com/press"},
 ...[30,44,48].map(i=>({...houseFilms[i],group:"Motion"}))
];