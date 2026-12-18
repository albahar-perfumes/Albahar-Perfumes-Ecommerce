# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T15:23:17.992Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.01887 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00000 | 2871 | 3207 | 77 | 66 |
| Home | English | 0.00000 | 0.00000 | 2877 | 2874 | 89 | 81 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 2899 | 93 | 93 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2641 | 96 | 95 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3032 | 93 | 93 |
| Product | English | 0.00666 | 0.00000 | 2737 | 2703 | 96 | 95 |
| Cart | Arabic | 0.01794 | 0.01887 | 965 | 904 | 97 | 89 |
| Cart | English | 0.00405 | 0.00162 | 888 | 860 | 99 | 89 |
| Checkout | Arabic | 0.03170 | 0.00016 | 963 | 927 | 98 | 86 |
| Checkout | English | 0.02791 | 0.00000 | 896 | 839 | 99 | 95 |

The delivery estimate stopped pushing the checkout form down. Arabic cart CLS rose by 0.00093 but stayed below the target. Performance scores fell on eight rows and held steady on two. The Arabic home page had the largest LCP increase at 336 ms. Arabic checkout had the largest score drop at 12 points. These runs do not establish a general speed improvement.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again on `bd3a2b0` after the layout fixes and the order source change. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. We did not reproduce the earlier product CLS of 0.78 to 0.87. These measurements do not cover live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00009, 0.00000 | 3486, 2974, 3207 | 66, 69, 63 |
| Home | en | 0.00000, 0.00000, 0.00000 | 2874, 2962, 2766 | 81, 76, 89 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 2931, 2899, 2890 | 93, 94, 93 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2641, 2611, 3069 | 97, 95, 84 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3104, 3032, 3009 | 81, 93, 94 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2726, 2703, 2693 | 96, 94, 95 |
| Cart | ar | 0.00496, 0.01887, 0.01887 | 904, 863, 919 | 89, 95, 87 |
| Cart | en | 0.00162, 0.00168, 0.00162 | 860, 908, 858 | 89, 83, 93 |
| Checkout | ar | 0.00016, 0.00016, 0.00016 | 955, 927, 860 | 81, 86, 94 |
| Checkout | en | 0.00007, 0.00000, 0.00000 | 833, 839, 872 | 96, 94, 95 |
