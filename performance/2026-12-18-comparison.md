# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T12:35:21.597Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten page and language combinations passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.00526 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00009 | 2871 | 3098 | 77 | 69 |
| Home | English | 0.00000 | 0.00000 | 2877 | 2963 | 89 | 81 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 3152 | 93 | 83 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2809 | 96 | 86 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3282 | 93 | 79 |
| Product | English | 0.00666 | 0.00000 | 2737 | 2972 | 96 | 82 |
| Cart | Arabic | 0.01794 | 0.00526 | 965 | 924 | 97 | 81 |
| Cart | English | 0.00405 | 0.00168 | 888 | 985 | 99 | 75 |
| Checkout | Arabic | 0.03170 | 0.00016 | 963 | 1237 | 98 | 74 |
| Checkout | English | 0.02791 | 0.00007 | 896 | 1012 | 99 | 80 |

The delivery estimate stopped pushing the checkout form down. Performance scores fell on all ten rows. The largest drop was 24 points on both the English cart and Arabic checkout. LCP increased on nine rows, most on Arabic checkout at 274 ms. These runs show more stable layouts but do not explain the speed differences.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again on `62f35bb` after the layout fixes. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. They do not measure live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00009, 0.00009 | 3800, 3098, 3023 | 58, 69, 74 |
| Home | en | 0.00000, 0.00000, 0.00000 | 2950, 2963, 2987 | 85, 81, 77 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 3289, 3152, 3130 | 70, 83, 85 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2774, 2809, 2859 | 86, 92, 86 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3246, 3282, 3307 | 77, 79, 79 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2972, 2809, 3024 | 81, 91, 82 |
| Cart | ar | 0.00526, 0.01887, 0.00526 | 973, 899, 924 | 84, 81, 80 |
| Cart | en | 0.00168, 0.00168, 0.00168 | 985, 1058, 921 | 75, 73, 79 |
| Checkout | ar | 0.00016, 0.00016, 0.00010 | 1237, 1277, 968 | 73, 74, 82 |
| Checkout | en | 0.00007, 0.00007, 0.00007 | 992, 1012, 1024 | 80, 81, 77 |
