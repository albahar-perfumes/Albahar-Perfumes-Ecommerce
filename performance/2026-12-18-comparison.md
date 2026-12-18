# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T13:04:06.389Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.00659 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00000 | 2871 | 3107 | 77 | 67 |
| Home | English | 0.00000 | 0.00000 | 2877 | 2965 | 89 | 84 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 3043 | 93 | 86 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2859 | 96 | 87 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3329 | 93 | 73 |
| Product | English | 0.00666 | 0.00000 | 2737 | 3053 | 96 | 81 |
| Cart | Arabic | 0.01794 | 0.00659 | 965 | 920 | 97 | 82 |
| Cart | English | 0.00405 | 0.00162 | 888 | 868 | 99 | 90 |
| Checkout | Arabic | 0.03170 | 0.00010 | 963 | 912 | 98 | 85 |
| Checkout | English | 0.02791 | 0.00007 | 896 | 890 | 99 | 81 |

The delivery estimate stopped pushing the checkout form down. Performance scores fell on all ten rows. The largest drop was 20 points on the Arabic product page. LCP increased on home, listing and product pages in both languages, most on the English product page at 316 ms. Cart and checkout LCP decreased in both languages. These runs show more stable layouts but do not explain the speed differences.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again on `1aaa9a3` after the layout fixes and the order source change. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. We did not reproduce the earlier product CLS of 0.78 to 0.87. These measurements do not cover live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00009, 0.00000 | 3606, 3107, 3061 | 60, 67, 69 |
| Home | en | 0.00000, 0.00000, 0.00043 | 2996, 2965, 2945 | 78, 86, 84 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 3043, 3005, 3056 | 88, 86, 82 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2901, 2790, 2859 | 87, 89, 82 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3454, 3289, 3329 | 73, 81, 72 |
| Product | en | 0.00000, 0.00000, 0.00000 | 3053, 3024, 3072 | 83, 81, 78 |
| Cart | ar | 0.00659, 0.01887, 0.00526 | 921, 890, 920 | 84, 82, 78 |
| Cart | en | 0.00168, 0.00162, 0.00162 | 901, 868, 867 | 84, 90, 90 |
| Checkout | ar | 0.00010, 0.00010, 0.00016 | 912, 909, 914 | 80, 88, 85 |
| Checkout | en | 0.00000, 0.00007, 0.00007 | 890, 876, 969 | 90, 81, 76 |
