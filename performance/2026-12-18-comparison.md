# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T16:08:15.493Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.01887 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00009 | 2871 | 2898 | 77 | 78 |
| Home | English | 0.00000 | 0.00000 | 2877 | 3220 | 89 | 69 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 3247 | 93 | 70 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2946 | 96 | 74 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3243 | 93 | 77 |
| Product | English | 0.00666 | 0.00000 | 2737 | 3102 | 96 | 71 |
| Cart | Arabic | 0.01794 | 0.01887 | 965 | 962 | 97 | 72 |
| Cart | English | 0.00405 | 0.00168 | 888 | 909 | 99 | 72 |
| Checkout | Arabic | 0.03170 | 0.00016 | 963 | 974 | 98 | 73 |
| Checkout | English | 0.02791 | 0.00007 | 896 | 903 | 99 | 71 |

The delivery estimate stopped pushing the checkout form down. Arabic cart CLS rose by 0.00093 but stayed below the target. Performance scores fell on nine rows. English checkout had the largest drop at 28 points. LCP increased on nine rows, with the largest increase at 365 ms on the English product page. These runs do not establish a speed improvement.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again on `f5596dc` after the layout fixes and the order source change. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. We did not reproduce the earlier product CLS of 0.78 to 0.87. These measurements do not cover live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00009, 0.00009 | 3546, 2898, 2807 | 63, 85, 78 |
| Home | en | 0.00044, 0.00000, 0.00000 | 3220, 3146, 3256 | 69, 67, 70 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 3230, 3247, 3287 | 70, 67, 73 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2946, 2915, 2980 | 74, 77, 71 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3243, 3196, 3291 | 77, 81, 72 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2973, 3102, 3224 | 81, 71, 70 |
| Cart | ar | 0.01887, 0.00659, 0.01887 | 926, 1049, 962 | 71, 72, 74 |
| Cart | en | 0.00168, 0.00168, 0.00168 | 909, 905, 914 | 74, 71, 72 |
| Checkout | ar | 0.00016, 0.00016, 0.00010 | 1000, 974, 920 | 72, 73, 73 |
| Checkout | en | 0.00007, 0.00007, 0.00007 | 930, 903, 880 | 71, 71, 73 |
