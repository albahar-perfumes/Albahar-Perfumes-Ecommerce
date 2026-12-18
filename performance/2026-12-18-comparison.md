# Mobile shopping before and after, 2026-12-18

All ten median cumulative layout shift values were below 0.1. The highest median fell from 0.03085 on Arabic checkout to 0.01316 on the Arabic cart. Both product pages stayed below 0.0002. Four rows had slightly more shift than before. The largest increase was 0.00296 on Arabic home.

The table compares `main` at `83dc7bf` with the layout fixes at `1014d65`. Each column shows the median of three cold loads per page and language. CLS measures cumulative layout shift. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00446 | 0.00742 | 2809 | 2733 | 85 | 91 |
| Home | English | 0.00005 | 0.00189 | 2690 | 2755 | 96 | 95 |
| Listing | Arabic | 0.00006 | 0.00109 | 2932 | 2831 | 93 | 96 |
| Listing | English | 0.00131 | 0.00131 | 2535 | 2582 | 97 | 97 |
| Product | Arabic | 0.00663 | 0.00018 | 2978 | 2955 | 95 | 94 |
| Product | English | 0.00666 | 0.00017 | 2653 | 2648 | 97 | 97 |
| Cart | Arabic | 0.02000 | 0.01316 | 847 | 862 | 100 | 100 |
| Cart | English | 0.00034 | 0.00199 | 830 | 842 | 100 | 99 |
| Checkout | Arabic | 0.03085 | 0.00285 | 846 | 885 | 100 | 99 |
| Checkout | English | 0.02787 | 0.00121 | 852 | 851 | 99 | 97 |

## Speed checks

An earlier comparison used separate runs several hours apart. Nine scores fell. English checkout lost 28 points and English product LCP rose by 365 ms. The matched runs above did not reproduce drops of that size. The earlier runs used different revisions and did not control for machine load, so they cannot establish a cause.

We isolated one cost by changing only the fallback font selection in the same build. Selecting extra local font faces raised median total blocking time on English checkout from 26 to 162 ms and on English cart from 60 to 129 ms. We removed those faces. Matching the fonts by x-height then made two Arabic footer paragraphs wrap onto extra lines. Arabic cart CLS reached 0.11227. The final CSS uses the measured cap heights instead. The compressed entry script and stylesheet together grew by 0.46 kB against `main`.

We swapped ports and ran four more pairs on five page and language combinations to check whether the differences persisted. This table shows the medians across all seven pairs. All times are in milliseconds.

| Page | Language | LCP before | LCP after | Score before | Score after | Blocking before | Blocking after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | English | 2696 | 2755 | 96 | 94 | 91 | 151 |
| Product | English | 2660 | 2661 | 97 | 97 | 20 | 63 |
| Cart | English | 830 | 834 | 100 | 99 | 29 | 59 |
| Checkout | Arabic | 850 | 860 | 100 | 99 | 77 | 142 |
| Checkout | English | 829 | 831 | 100 | 99 | 72 | 104 |

English home took longer in all seven pairs. Its median LCP rose by 59 ms, about 2.2%, and its score fell by two points. The browser spent more time on style and layout in every pair. Preloading the Latin font in a separate three-pair experiment raised English checkout blocking time from 25 to 168 ms against `main`, so we left the preload out. The final measurements show lower shift on product and checkout, with some extra blocking time. They do not show a general speed improvement.

## Conditions

We started the matched run at 2026-12-18T17:57:56.033Z on one Windows machine with Node 26.2.0, Lighthouse 13.9.0 and Chrome/149.0.7827.55. We built both revisions with the same dependencies and isolated production configuration. We used the mobile profile with a 412 by 823 viewport and simulated slow 4G.

We ran the two builds one at a time on separate loopback ports. Each pair used the same page and language. We alternated which build ran first across pairs and reversed the order on each pass. We required two consecutive 2.5 second samples below 35% CPU use before each pair. Other work could still start during a load. Each load used a fresh browser context. Both builds used the same local photos, six synthetic products, a single product photo and review, and one guest cart item. Announcements were off. The fixture delayed API replies by 300 ms and fonts by 150 ms.

The [original baseline](2026-12-18-baseline.md) records `0e43cec` before the order source change. Both that baseline and the matched `main` build met the target. Neither reproduced the earlier product CLS of 0.78 to 0.87. These measurements describe local fixtures, not live customer sessions.

## Individual loads

Each cell lists the three measurements in time order. TBT is total blocking time in milliseconds.

| Page | Language | Build | CLS | LCP in ms | Score | TBT in ms |
| --- | --- | --- | --- | --- | --- | --- |
| Home | Arabic | Before | 0.00446, 0.00511, 0.00000 | 3385, 2809, 2690 | 81, 85, 90 | 450, 435, 317 |
| Home | Arabic | After | 0.00742, 0.00192, 0.00926 | 2733, 2753, 2702 | 91, 84, 91 | 252, 472, 252 |
| Home | English | Before | 0.00005, 0.00208, 0.00005 | 2738, 2677, 2690 | 96, 96, 96 | 68, 102, 92 |
| Home | English | After | 0.00189, 0.00189, 0.00189 | 2751, 2763, 2755 | 95, 92, 95 | 146, 210, 144 |
| Listing | Arabic | Before | 0.00008, 0.00006, 0.00005 | 2761, 2932, 2959 | 96, 93, 93 | 22, 161, 160 |
| Listing | Arabic | After | 0.00109, 0.00109, 0.00109 | 2981, 2803, 2831 | 93, 96, 96 | 156, 42, 29 |
| Listing | English | Before | 0.00131, 0.00131, 0.00131 | 2535, 2594, 2528 | 97, 94, 97 | 38, 188, 24 |
| Listing | English | After | 0.00131, 0.00131, 0.00131 | 2584, 2582, 2555 | 97, 97, 97 | 50, 46, 55 |
| Product | Arabic | Before | 0.00663, 0.00663, 0.00664 | 2987, 2975, 2978 | 95, 95, 95 | 26, 18, 22 |
| Product | Arabic | After | 0.00018, 0.00018, 0.00018 | 2955, 3006, 2944 | 94, 95, 94 | 68, 55, 65 |
| Product | English | Before | 0.00651, 0.00666, 0.00666 | 2626, 2653, 2660 | 97, 97, 97 | 41, 20, 28 |
| Product | English | After | 0.00017, 0.00017, 0.00017 | 2634, 2838, 2648 | 97, 93, 97 | 44, 180, 19 |
| Cart | Arabic | Before | 0.01637, 0.02000, 0.02446 | 847, 841, 847 | 97, 100, 100 | 187, 47, 43 |
| Cart | Arabic | After | 0.02000, 0.01056, 0.01316 | 862, 889, 851 | 100, 95, 100 | 68, 269, 71 |
| Cart | English | Before | 0.00034, 0.00034, 0.00244 | 836, 830, 829 | 99, 100, 100 | 113, 29, 23 |
| Cart | English | After | 0.00361, 0.00199, 0.00199 | 873, 835, 842 | 95, 99, 99 | 265, 98, 106 |
| Checkout | Arabic | Before | 0.03322, 0.03025, 0.03085 | 846, 843, 850 | 100, 100, 100 | 61, 65, 57 |
| Checkout | Arabic | After | 0.00285, 0.00247, 0.00285 | 858, 902, 885 | 99, 95, 99 | 146, 254, 136 |
| Checkout | English | Before | 0.02934, 0.00195, 0.02787 | 855, 827, 852 | 99, 100, 97 | 134, 72, 203 |
| Checkout | English | After | 0.00121, 0.00121, 0.00121 | 855, 829, 851 | 95, 99, 97 | 251, 107, 202 |

## Additional pairs

These four extra loads per build started at 2026-12-18T18:14:44.240Z. The seven-pair table includes these loads and the first three above.

| Page | Language | Build | LCP in ms | Score | TBT in ms |
| --- | --- | --- | --- | --- | --- |
| Home | English | Before | 2696, 2709, 2679, 2701 | 96, 96, 94, 96 | 82, 91, 194, 74 |
| Home | English | After | 3084, 2753, 2752, 2758 | 76, 92, 95, 94 | 758, 214, 142, 151 |
| Product | English | Before | 2644, 2666, 2661, 2673 | 97, 97, 97, 97 | 18, 32, 16, 17 |
| Product | English | After | 2683, 2654, 2702, 2661 | 96, 97, 96, 97 | 97, 20, 95, 63 |
| Cart | English | Before | 827, 831, 824, 834 | 99, 100, 100, 100 | 125, 22, 23, 71 |
| Cart | English | After | 831, 821, 834, 827 | 100, 98, 100, 100 | 45, 59, 41, 51 |
| Checkout | Arabic | Before | 843, 852, 862, 855 | 100, 99, 99, 99 | 77, 123, 143, 116 |
| Checkout | Arabic | After | 869, 860, 853, 859 | 98, 99, 100, 99 | 165, 142, 77, 134 |
| Checkout | English | Before | 829, 825, 837, 826 | 100, 100, 100, 100 | 28, 27, 77, 24 |
| Checkout | English | After | 831, 829, 829, 840 | 100, 99, 99, 99 | 55, 104, 95, 104 |
