# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T13:47:55.751Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.00659 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00000 | 2871 | 3060 | 77 | 67 |
| Home | English | 0.00000 | 0.00000 | 2877 | 3081 | 89 | 69 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 3263 | 93 | 71 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2785 | 96 | 86 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3236 | 93 | 80 |
| Product | English | 0.00666 | 0.00000 | 2737 | 2944 | 96 | 81 |
| Cart | Arabic | 0.01794 | 0.00659 | 965 | 924 | 97 | 81 |
| Cart | English | 0.00405 | 0.00168 | 888 | 878 | 99 | 83 |
| Checkout | Arabic | 0.03170 | 0.00016 | 963 | 914 | 98 | 83 |
| Checkout | English | 0.02791 | 0.00007 | 896 | 865 | 99 | 87 |

The delivery estimate stopped pushing the checkout form down. Performance scores fell on all ten rows. The Arabic listing had the largest score drop at 22 points and the largest LCP increase at 323 ms. LCP increased on home, listing and product pages in both languages. Cart and checkout LCP decreased in both languages. These runs show more stable layouts but do not explain the speed differences.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again on `70e6743` after the layout fixes and the order source change. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. We did not reproduce the earlier product CLS of 0.78 to 0.87. These measurements do not cover live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00000, 0.00000 | 3666, 3047, 3060 | 58, 70, 67 |
| Home | en | 0.00044, 0.00000, 0.00000 | 3053, 3126, 3081 | 71, 68, 69 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 3263, 3272, 3189 | 71, 78, 71 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2755, 2895, 2785 | 92, 80, 86 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3270, 3236, 3233 | 80, 85, 80 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2944, 2986, 2805 | 81, 78, 92 |
| Cart | ar | 0.00659, 0.00659, 0.00496 | 944, 924, 913 | 80, 81, 87 |
| Cart | en | 0.00168, 0.00168, 0.00168 | 878, 859, 879 | 89, 83, 83 |
| Checkout | ar | 0.00016, 0.00016, 0.00016 | 914, 899, 943 | 87, 81, 83 |
| Checkout | en | 0.00007, 0.00007, 0.00007 | 869, 865, 864 | 89, 85, 87 |
