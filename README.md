# Déjà view

**"Jab hum chote the tab ye hitech city vitech city nai tha"**  
**"Kuch bhi hojao mama, old city ki ronak nahi badalti"**  
**"Nilofer ki chai? chalo tumaku asal irani chai aur osmania biscuit khilatu mehfil pe"**  

Too much family bonding made me realise that most of my relatives have a favourite version of Hyderabad. Everyone has a story about how the city used to look, how much it has grown, and what stood where. It got me thinking about whether there was a way to actually see some of it. And like a true developer, I put all that curiosity into a github repo.

![Built-up Hyderabad spreading from 1975 to 2020](assets/growth.gif)

*Built-up surface, 1975 to 2020, modelled from satellite images. Roads and lakes are today's, so you can find your way around. GHS-BUILT-S R2023A © European Union, © OpenStreetMap contributors.*

> **Fun fact:** Hyd might change, but a random distant hydi phupho and their *"Baji aapka bacha salam hi nahi kara"* wouldn't.

## Six ways to look at one city

| Tab | What it shows |
|---|---|
| 🕰️ **Time Machine** | Watch the city spread from 1975 to 2020, or swipe between two years |
| 📍 **Any Place** | Click any spot to see what was there before |
| 💧 **Lost Lakes** | See which lakes shrank, which grew and which show no clear change |
| 🏙️ **City Today** | Driving reach, ground heat and population density |
| 📖 **Stories** | Short histories where every sentence has a source |
| 🔮 **What If?** | Close a road, add a road, refill a lake or plant trees, and see the estimated effect |

![Any Place at HITEC City: almost no buildings in 1990, built up by 2000](assets/place.webp)

*HITEC City: almost no buildings in 1990, built up by 2000.*

![Mir Alam Tank, open water in 1990-92 on the left and 2022-24 on the right](assets/lakes.webp)

*Mir Alam Tank: 137 hectares of open water in 1990–92, 75 in 2022–24.*

![A closed road in Banjara Hills with the imagined detour in violet](assets/scenario.webp)

*Shut Road No 12 and the detour appears.*

## Live
**[Open the live site](https://dejaview-k8h6.onrender.com)**. It runs on a free server that sleeps when nobody is using it, so the first load can take a minute or two.

## How the numbers are made

```mermaid
%%{init: {"flowchart": {"rankSpacing": 28, "nodeSpacing": 24, "padding": 10}}}%%
flowchart LR
  A["<b>1. Collect</b><br/>satellite images,<br/>OpenStreetMap"]
  B["<b>2. Measure</b><br/>UTM 44N metres,<br/>clouds masked"]
  C{{"<b>3. Compare</b><br/>same satellite<br/>family, resolution,<br/>boundary type?"}}
  D{{"<b>4. Check</b><br/>bigger than<br/>the shoreline<br/>uncertainty?"}}
  E["<b>Change reported</b><br/>source and<br/>confidence shown"]
  F["<b>No figure</b><br/>reason shown"]
  G["<b>No change claimed</b><br/>both sizes shown"]
  A --> B --> C
  C -- Yes --> D
  C -- No --> F
  D -- Yes --> E
  D -- No --> G
  classDef step fill:#12303f,stroke:#4dd8e6,color:#ffffff
  classDef check fill:#3d2f17,stroke:#e7ad65,color:#ffffff
  classDef stop fill:#2b303b,stroke:#8b95a7,color:#ffffff
  class A,B,E step
  class C,D check
  class F,G stop
```

Every value is labelled **observed** (seen by a satellite or mapped by a person), **derived** (calculated from observations) or **simulated** (a what-if or a projection).

For developers: datasets are listed in [`manifest.yaml`](data/manifest.yaml), and the comparison and confidence rules are in [`confidence.py`](backend/app/core/confidence.py). Lake water is mapped with the MNDWI water index on post-monsoon Landsat composites.

## Try it

You need Node 22, pnpm, Python 3.12, uv, Docker and [just](https://github.com/casey/just).

```sh
just setup
just tiles-basemap   # builds the map once, about 560 MB to download
just dev             # http://localhost:5173
```

That gives you the map. The lakes, time travel and routing need a few more build steps, all in [SETUP.md](SETUP.md).

**Built with** React, TypeScript, MapLibre, FastAPI, PostGIS and open satellite data.

## Credits

- **Map, places and roads:** [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), extract by [Geofabrik](https://download.geofabrik.de/). Licence: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- **Lakes, satellite views and heat:** Landsat imagery courtesy of the U.S. Geological Survey, accessed through Microsoft Planetary Computer. Licence: Public domain.
- **Built-up surface:** [GHS-BUILT-S R2023A](https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA) © European Union (Pesaresi & Politis, 2023). Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Population:** [GHS-POP R2023A](https://doi.org/10.2905/2FF68A52-5B5B-4A22-8F40-C41DA8332CFE) © European Union (Schiavina, Freire, Carioli & MacManus, 2023). Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Water history:** Source: EC JRC/Google ([Pekel et al., 2016](https://doi.org/10.1038/nature20584)). Licence: Free, no restriction of use.
- **Land cover:** © [ESA WorldCover](https://esa-worldcover.org/en) project 2020 and 2021 / Contains modified Copernicus Sentinel data (2020 and 2021) processed by ESA WorldCover consortium. Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Fonts:** Geist, Geist Mono and Noto Sans. Licence: [OFL 1.1](https://openfontlicense.org/).

Story sources are listed inside each story, and the app's **About** page (gear menu) explains the methods.

The code is [MIT](LICENSE). Each dataset keeps its own licence.
