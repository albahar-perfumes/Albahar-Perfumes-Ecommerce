# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T11:52:39.838Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.00659 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00000 | 2871 | 3000 | 77 | 71 |
| Home | English | 0.00000 | 0.00000 | 2877 | 2880 | 89 | 84 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 3127 | 93 | 76 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2818 | 96 | 80 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3091 | 93 | 87 |
| Product | English | 0.00666 | 0.00000 | 2737 | 2804 | 96 | 89 |
| Cart | Arabic | 0.01794 | 0.00659 | 965 | 932 | 97 | 81 |
| Cart | English | 0.00405 | 0.00168 | 888 | 931 | 99 | 86 |
| Checkout | Arabic | 0.03170 | 0.00016 | 963 | 967 | 98 | 86 |
| Checkout | English | 0.02791 | 0.00000 | 896 | 873 | 99 | 91 |

The delivery estimate stopped pushing the checkout form down. Performance scores fell on all ten rows. The largest drop was 17 points on the Arabic listing, where LCP increased by 187 ms. These runs show more stable layouts but do not establish a speed improvement or explain the score changes.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again after the layout fixes. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. They do not measure live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00000, 0.00009 | 3702, 3000, 2992 | 63, 72, 71 |
| Home | en | 0.00000, 0.00000, 0.00000 | 2973, 2819, 2880 | 76, 85, 84 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 3127, 3096, 3167 | 82, 76, 74 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2847, 2818, 2770 | 80, 82, 79 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3233, 3063, 3091 | 79, 90, 87 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2728, 2815, 2804 | 93, 89, 88 |
| Cart | ar | 0.00659, 0.01887, 0.00526 | 1202, 932, 897 | 73, 81, 89 |
| Cart | en | 0.00168, 0.00162, 0.00168 | 931, 868, 1047 | 86, 91, 81 |
| Checkout | ar | 0.00016, 0.00016, 0.00016 | 967, 905, 1038 | 86, 86, 82 |
| Checkout | en | 0.00000, 0.00008, 0.00000 | 873, 863, 883 | 95, 82, 91 |
