# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T14:44:18.257Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.01155 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00009 | 2871 | 3113 | 77 | 68 |
| Home | English | 0.00000 | 0.00000 | 2877 | 2984 | 89 | 80 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 3189 | 93 | 78 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2740 | 96 | 85 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3204 | 93 | 87 |
| Product | English | 0.00666 | 0.00000 | 2737 | 2866 | 96 | 86 |
| Cart | Arabic | 0.01794 | 0.01155 | 965 | 892 | 97 | 88 |
| Cart | English | 0.00405 | 0.00162 | 888 | 878 | 99 | 86 |
| Checkout | Arabic | 0.03170 | 0.00016 | 963 | 893 | 98 | 86 |
| Checkout | English | 0.02791 | 0.00000 | 896 | 865 | 99 | 89 |

The delivery estimate stopped pushing the checkout form down. Performance scores fell on all ten rows. The Arabic listing had the largest drop at 15 points and the largest LCP increase at 249 ms. LCP increased on the home, listing and product pages in both languages. It decreased on cart and checkout in both languages. These runs show more stable layouts but do not explain the speed differences.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again on `55591f3` after the layout fixes and the order source change. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. We did not reproduce the earlier product CLS of 0.78 to 0.87. These measurements do not cover live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00009, 0.00009 | 3641, 3113, 2983 | 59, 68, 73 |
| Home | en | 0.00000, 0.00000, 0.00000 | 3031, 2959, 2984 | 80, 79, 82 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 3189, 3142, 3279 | 78, 84, 67 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2704, 2761, 2740 | 85, 82, 90 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3168, 3204, 3256 | 87, 90, 84 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2857, 2866, 2926 | 83, 89, 86 |
| Cart | ar | 0.01887, 0.00659, 0.01155 | 891, 892, 913 | 88, 85, 91 |
| Cart | en | 0.00168, 0.00162, 0.00162 | 914, 878, 865 | 75, 86, 91 |
| Checkout | ar | 0.00016, 0.00016, 0.00016 | 886, 957, 893 | 86, 80, 89 |
| Checkout | en | 0.00000, 0.00000, 0.00007 | 865, 864, 890 | 89, 90, 85 |
