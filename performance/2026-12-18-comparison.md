# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T14:13:20.933Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.00575 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00009 | 2871 | 3071 | 77 | 69 |
| Home | English | 0.00000 | 0.00000 | 2877 | 2975 | 89 | 78 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 3107 | 93 | 87 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2805 | 96 | 83 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3105 | 93 | 86 |
| Product | English | 0.00666 | 0.00000 | 2737 | 2798 | 96 | 92 |
| Cart | Arabic | 0.01794 | 0.00575 | 965 | 930 | 97 | 87 |
| Cart | English | 0.00405 | 0.00168 | 888 | 879 | 99 | 91 |
| Checkout | Arabic | 0.03170 | 0.00016 | 963 | 916 | 98 | 80 |
| Checkout | English | 0.02791 | 0.00007 | 896 | 907 | 99 | 83 |

The delivery estimate stopped pushing the checkout form down. Performance scores fell on all ten rows. Arabic checkout had the largest drop at 18 points, even though its LCP decreased by 47 ms. LCP increased on seven rows, most on the Arabic home page at 200 ms. These runs show more stable layouts but do not explain the speed differences.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again on `e02eb60` after the layout fixes and the order source change. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. We did not reproduce the earlier product CLS of 0.78 to 0.87. These measurements do not cover live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00009, 0.00009 | 3620, 2894, 3071 | 60, 71, 69 |
| Home | en | 0.00000, 0.00000, 0.00000 | 2999, 2975, 2901 | 70, 78, 79 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 3107, 3101, 3154 | 81, 87, 88 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2805, 2891, 2632 | 80, 83, 84 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3158, 3105, 3096 | 74, 86, 91 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2798, 2801, 2760 | 94, 91, 92 |
| Cart | ar | 0.00575, 0.00526, 0.01887 | 930, 891, 1001 | 92, 87, 76 |
| Cart | en | 0.00162, 0.00168, 0.00168 | 869, 879, 956 | 91, 95, 78 |
| Checkout | ar | 0.00016, 0.00016, 0.00016 | 919, 905, 916 | 93, 80, 80 |
| Checkout | en | 0.00007, 0.00007, 0.00007 | 907, 924, 860 | 83, 78, 88 |
