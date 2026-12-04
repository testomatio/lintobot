### ❌ lintobot: 81 files · 4 errors · 86 warnings · 92 notes

<details>
<summary>❌ <code>app/services/async_service.rb</code> — 1 error</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ❌ **other (94%) · bulk 0%, external 6%, io 0%, multimodal 0%, language 0%** — other 94% > 70% · lines 1–47
- ✅ not focused on a Project (92%) · project 0%, badproject 1%, other 7%

</details>

<details>
<summary>❌ <code>app/services/monkey_service.rb</code> — 1 error, 1 warning · 316 lines</summary>

*Is a @​project scoped, calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 74% · lines 1–300
- ✅ all variables have meaningful names and follow rails conventions — 50–56%
- ❌ **no comments that restate the code** — 95% · lines 1–316
- ✅ logic is easy to follow — 57–68%
- ✅ other (47%) · bulk 21%, external 9%, io 1%, multimodal 19%, language 4%
- ✅ focused on a single Project and has @​project instance (66%) · nonproject 27%, badproject 4%, other 4%

</details>

<details>
<summary>❌ <code>app/services/query_language_service.rb</code> — 1 error</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ❌ **other (71%) · bulk 0%, external 1%, io 0%, multimodal 0%, language 28%** — other 71% > 70% · lines 1–3
- ✅ not focused on a Project (83%) · project 1%, badproject 6%, other 10%

</details>

<details>
<summary>❌ <code>app/services/run_stats_service.rb</code> — 1 error</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ❌ **other (72%) · bulk 5%, external 12%, io 0%, multimodal 10%, language 1%** — other 72% > 70% · lines 1–29
- ✅ focused on a single Project and has @​project instance (89%) · nonproject 3%, badproject 5%, other 2%

</details>

<details>
<summary>⚠️ <code>app/services/ai_service.rb</code> — 2 warnings · 727 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 89% · lines 1–727
- ✅ all variables have meaningful names and follow rails conventions — 34–41%
- ⚠️ **no comments that restate the code** — 78% · lines 1–300, 601–727
- ✅ logic is easy to follow — 58–67%
- ✅ used to access external services (57%) · bulk 2%, io 3%, multimodal 4%, language 4%, other 31%
- ✅ not focused on a Project (52%) · project 32%, badproject 10%, other 6%

</details>

<details>
<summary>⚠️ <code>app/services/analytics_service.rb</code> — 2 warnings · 518 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 89% · lines 1–518
- ✅ all variables have meaningful names and follow rails conventions — 32–40%
- ⚠️ **no comments that restate the code** — 87% · lines 301–518
- ✅ logic is easy to follow — 53–58%
- ✅ other (42%) · bulk 32%, external 9%, io 1%, multimodal 12%, language 4%
- ✅ not focused on a Project (37%) · project 27%, badproject 32%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/branch_merge_service.rb</code> — 1 warning</summary>

*Calls other services, launches jobs*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ⚠️ **logic is easy to follow** — 81%
- ✅ performs bulk operaitons on multiple models (41%) · external 6%, io 1%, multimodal 26%, language 0%, other 25%
- ✅ has models of the same project but does not use @​project (52%) · project 27%, nonproject 16%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/bulk_analytics_service.rb</code> — 3 warnings · 971 lines</summary>

- ⚠️ **is focused on a single purpose** — 89% · lines 1–971
- ⚠️ **all variables have meaningful names and follow rails conventions** — 84% · lines 1–971
- ✅ no comments that restate the code — 59–64%
- ⚠️ **logic is easy to follow** — 83% · lines 1–971
- ✅ other (41%) · bulk 40%, external 8%, io 0%, multimodal 6%, language 6%
- ✅ not focused on a Project (71%) · project 2%, badproject 22%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/bulk_service.rb</code> — 2 warnings · 622 lines</summary>

*Is a @​project scoped, calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 86% · lines 1–622
- ✅ all variables have meaningful names and follow rails conventions — 39–51%
- ✅ no comments that restate the code — 9–63%
- ⚠️ **logic is easy to follow** — 77% · lines 1–600
- ✅ performs bulk operaitons on multiple models (55%) · external 2%, io 2%, multimodal 12%, language 8%, other 21%
- ✅ focused on a single Project and has @​project instance (44%) · nonproject 34%, badproject 16%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/ci_service.rb</code> — 1 warning</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 76%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ logic is easy to follow
- ✅ other (45%) · bulk 1%, external 44%, io 3%, multimodal 4%, language 3%
- ✅ not focused on a Project (61%) · project 20%, badproject 15%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/cleanup_service.rb</code> — 2 warnings</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 80%
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **no comments that restate the code** — 74%
- ✅ logic is easy to follow
- ✅ performs bulk operaitons on multiple models (59%) · external 2%, io 0%, multimodal 16%, language 0%, other 23%
- ✅ focused on a single Project and has @​project instance (37%) · nonproject 23%, badproject 37%, other 3%

</details>

<details>
<summary>⚠️ <code>app/services/clone_service.rb</code> — 2 warnings · 453 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 83% · lines 1–453
- ✅ all variables have meaningful names and follow rails conventions — 44–49%
- ✅ no comments that restate the code — 42–64%
- ⚠️ **logic is easy to follow** — 79% · lines 1–300
- ✅ other (35%) · bulk 33%, external 3%, io 1%, multimodal 27%, language 0%
- ✅ focused on a single Project and has @​project instance (46%) · nonproject 21%, badproject 29%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/company_subscription_service.rb</code> — 2 warnings</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 83%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ⚠️ **logic is easy to follow** — 83%
- ✅ performs bulk operaitons on multiple models (37%) · external 6%, io 1%, multimodal 23%, language 0%, other 34%
- ✅ not focused on a Project (58%) · project 1%, badproject 33%, other 8%

</details>

<details>
<summary>⚠️ <code>app/services/company_users_service.rb</code> — 1 warning · 342 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 81% · lines 1–342
- ✅ all variables have meaningful names and follow rails conventions — 36–40%
- ✅ no comments that restate the code — 20–21%
- ✅ logic is easy to follow — 49–59%
- ✅ performs bulk operaitons on multiple models (59%) · external 0%, io 0%, multimodal 14%, language 0%, other 26%
- ✅ not focused on a Project (67%) · project 2%, badproject 25%, other 7%

</details>

<details>
<summary>⚠️ <code>app/services/counter_service.rb</code> — 1 warning</summary>

*Is a @​project scoped, launches jobs*

- ⚠️ **is focused on a single purpose** — 77%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ performs bulk operaitons on multiple models (41%) · external 3%, io 9%, multimodal 21%, language 1%, other 25%
- ✅ focused on a single Project and has @​project instance (78%) · nonproject 12%, badproject 9%, other 1%

</details>

<details>
<summary>⚠️ <code>app/services/data_consistency_service.rb</code> — 2 warnings · 728 lines</summary>

*Is a @​project scoped, calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 83% · lines 1–728
- ✅ all variables have meaningful names and follow rails conventions — 27–51%
- ⚠️ **no comments that restate the code** — 86% · lines 601–728
- ✅ logic is easy to follow — 47–66%
- ✅ performs bulk operaitons on multiple models (49%) · external 5%, io 0%, multimodal 20%, language 1%, other 25%
- ✅ focused on a single Project and has @​project instance (71%) · nonproject 15%, badproject 11%, other 2%

</details>

<details>
<summary>⚠️ <code>app/services/error_service.rb</code> — 1 warning</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 81%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ used to access external services (89%) · bulk 0%, io 3%, multimodal 0%, language 0%, other 8%
- ✅ not focused on a Project (88%) · project 1%, badproject 3%, other 8%

</details>

<details>
<summary>⚠️ <code>app/services/export_classical_tests_files_service.rb</code> — 1 warning · 568 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 86% · lines 1–568
- ✅ all variables have meaningful names and follow rails conventions — 34–35%
- ✅ no comments that restate the code — 57–67%
- ✅ logic is easy to follow — 56–63%
- ✅ parsing of a language or a format (43%) · bulk 11%, external 6%, io 2%, multimodal 13%, other 25%
- ✅ not focused on a Project (45%) · project 25%, badproject 24%, other 7%

</details>

<details>
<summary>⚠️ <code>app/services/export_spreadsheet_service.rb</code> — 1 warning</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ⚠️ **logic is easy to follow** — 76%
- ✅ other (25%) · bulk 22%, external 9%, io 17%, multimodal 15%, language 13%
- ✅ focused on a single Project and has @​project instance (45%) · nonproject 38%, badproject 14%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/gherkin_formatter_service.rb</code> — 1 warning</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ⚠️ **all variables have meaningful names and follow rails conventions** — 80%
- ✅ no comments that restate the code
- ✅ parsing of a language or a format (46%) · bulk 0%, external 16%, io 20%, multimodal 0%, other 18%
- ✅ not focused on a Project (78%) · project 3%, badproject 8%, other 12%

</details>

<details>
<summary>⚠️ <code>app/services/gherkin_service.rb</code> — 3 warnings · 905 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 87% · lines 1–900
- ✅ all variables have meaningful names and follow rails conventions — 51–59%
- ⚠️ **no comments that restate the code** — 72% · lines 301–600
- ⚠️ **logic is easy to follow** — 82% · lines 1–900
- ✅ parsing of a language or a format (66%) · bulk 8%, external 2%, io 1%, multimodal 6%, other 18%
- ✅ not focused on a Project (61%) · project 5%, badproject 24%, other 10%

</details>

<details>
<summary>⚠️ <code>app/services/import_spreadsheet_service.rb</code> — 3 warnings · 459 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 84% · lines 1–459
- ⚠️ **all variables have meaningful names and follow rails conventions** — 71% · lines 301–459
- ✅ no comments that restate the code — 58–62%
- ⚠️ **logic is easy to follow** — 76% · lines 1–459
- ✅ other (29%) · bulk 19%, external 5%, io 3%, multimodal 20%, language 24%
- ✅ focused on a single Project and has @​project instance (52%) · nonproject 29%, badproject 15%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/import_tests_service.rb</code> — 3 warnings · 517 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 87% · lines 1–517
- ✅ all variables have meaningful names and follow rails conventions — 49–66%
- ⚠️ **no comments that restate the code** — 74% · lines 1–300
- ⚠️ **logic is easy to follow** — 83% · lines 1–300
- ✅ other (43%) · bulk 17%, external 6%, io 5%, multimodal 18%, language 11%
- ✅ focused on a single Project and has @​project instance (53%) · nonproject 28%, badproject 15%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/issue_management_service.rb</code> — 1 warning · 417 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 86% · lines 1–417
- ✅ all variables have meaningful names and follow rails conventions — 38–40%
- ✅ no comments that restate the code — 10–56%
- ✅ logic is easy to follow — 34–63%
- ✅ used to access external services (51%) · bulk 4%, io 1%, multimodal 7%, language 8%, other 29%
- ✅ not focused on a Project (57%) · project 26%, badproject 13%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/jira_service.rb</code> — 1 warning · 1273 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 89% · lines 1–1200
- ✅ all variables have meaningful names and follow rails conventions — 32–66%
- ✅ no comments that restate the code — 30–63%
- ✅ logic is easy to follow — 36–63%
- ✅ used to access external services (73%) · bulk 7%, io 0%, multimodal 4%, language 3%, other 13%
- ✅ not focused on a Project (46%) · project 24%, badproject 22%, other 8%

</details>

<details>
<summary>⚠️ <code>app/services/jira_sync_service.rb</code> — 3 warnings</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 71%
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **no comments that restate the code** — 82%
- ⚠️ **logic is easy to follow** — 72%
- ✅ used to access external services (49%) · bulk 19%, io 0%, multimodal 16%, language 0%, other 16%
- ✅ not focused on a Project (49%) · project 7%, badproject 39%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/license_service.rb</code> — 1 warning</summary>

- ⚠️ **is focused on a single purpose** — 74%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ other (52%) · bulk 3%, external 7%, io 15%, multimodal 6%, language 18%
- ✅ not focused on a Project (69%) · project 1%, badproject 18%, other 11%

</details>

<details>
<summary>⚠️ <code>app/services/pdf_service.rb</code> — 2 warnings · 792 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 84% · lines 1–792
- ✅ all variables have meaningful names and follow rails conventions — 29–37%
- ⚠️ **no comments that restate the code** — 87% · lines 601–792
- ✅ logic is easy to follow — 44–52%
- ✅ other (60%) · bulk 1%, external 4%, io 4%, multimodal 2%, language 30%
- ✅ not focused on a Project (77%) · project 2%, badproject 9%, other 12%

</details>

<details>
<summary>⚠️ <code>app/services/plan_query_service.rb</code> — 2 warnings</summary>

*Is a @​project scoped, calls other services*

- ⚠️ **is focused on a single purpose** — 75%
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **no comments that restate the code** — 84%
- ✅ logic is easy to follow
- ✅ other (65%) · bulk 18%, external 4%, io 0%, multimodal 10%, language 3%
- ✅ focused on a single Project and has @​project instance (36%) · nonproject 36%, badproject 23%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/reporter_service.rb</code> — 2 warnings · 711 lines</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 87% · lines 1–711
- ✅ all variables have meaningful names and follow rails conventions — 44–59%
- ✅ no comments that restate the code — 35–49%
- ⚠️ **logic is easy to follow** — 80% · lines 1–300
- ✅ other (58%) · bulk 7%, external 14%, io 3%, multimodal 14%, language 5%
- ✅ not focused on a Project (51%) · project 24%, badproject 20%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/restore_service.rb</code> — 3 warnings · 349 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 78% · lines 1–349
- ✅ all variables have meaningful names and follow rails conventions — 36–42%
- ⚠️ **no comments that restate the code** — 72% · lines 1–300
- ⚠️ **logic is easy to follow** — 80% · lines 1–300
- ✅ performs bulk operaitons on multiple models (42%) · external 1%, io 0%, multimodal 30%, language 1%, other 26%
- ✅ focused on a single Project and has @​project instance (74%) · nonproject 14%, badproject 10%, other 2%

</details>

<details>
<summary>⚠️ <code>app/services/run_configuration_service.rb</code> — 2 warnings</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 77%
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **logic is easy to follow** — 76%
- ✅ performs bulk operaitons on multiple models (46%) · external 1%, io 1%, multimodal 21%, language 1%, other 30%
- ✅ has models of the same project but does not use @​project (50%) · project 21%, nonproject 23%, other 6%

</details>

<details>
<summary>⚠️ <code>app/services/run_entries_service.rb</code> — 2 warnings · 304 lines</summary>

- ⚠️ **is focused on a single purpose** — 82% · lines 1–300
- ✅ all variables have meaningful names and follow rails conventions — 40–53%
- ✅ no comments that restate the code — 30–40%
- ⚠️ **logic is easy to follow** — 78% · lines 1–300
- ✅ other (38%) · bulk 37%, external 2%, io 0%, multimodal 20%, language 3%
- ✅ has models of the same project but does not use @​project (43%) · project 22%, nonproject 31%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/run_export_service.rb</code> — 2 warnings · 325 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 85% · lines 1–325
- ✅ all variables have meaningful names and follow rails conventions — 27–33%
- ⚠️ **no comments that restate the code** — 76% · lines 1–300
- ✅ logic is easy to follow — 23–46%
- ✅ contains file/memory write operations (33%) · bulk 8%, external 5%, multimodal 15%, language 14%, other 24%
- ✅ not focused on a Project (55%) · project 19%, badproject 19%, other 7%

</details>

<details>
<summary>⚠️ <code>app/services/rungroups_filter_service.rb</code> — 1 warning</summary>

*Is a @​project scoped*

- ⚠️ **is focused on a single purpose** — 74%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ other (64%) · bulk 18%, external 1%, io 0%, multimodal 17%, language 1%
- ✅ focused on a single Project and has @​project instance (41%) · nonproject 41%, badproject 15%, other 3%

</details>

<details>
<summary>⚠️ <code>app/services/rungroups_stats_calculations_service.rb</code> — 1 warning</summary>

*Is a @​project scoped*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **logic is easy to follow** — 80%
- ✅ other (48%) · bulk 38%, external 3%, io 0%, multimodal 9%, language 1%
- ✅ not focused on a Project (40%) · project 23%, badproject 31%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/runs_compare_service.rb</code> — 2 warnings · 407 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 76% · lines 1–407
- ✅ all variables have meaningful names and follow rails conventions — 36–55%
- ✅ no comments that restate the code — 15–30%
- ⚠️ **logic is easy to follow** — 75% · lines 1–300
- ✅ other (69%) · bulk 16%, external 2%, io 0%, multimodal 10%, language 3%
- ✅ not focused on a Project (58%) · project 10%, badproject 27%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/runs_dashboard_list_service.rb</code> — 1 warning</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ⚠️ **all variables have meaningful names and follow rails conventions** — 74%
- ✅ other (41%) · bulk 22%, external 2%, io 0%, multimodal 33%, language 1%
- ✅ has models of the same project but does not use @​project (37%) · project 31%, nonproject 29%, other 3%

</details>

<details>
<summary>⚠️ <code>app/services/runs_export_to_xlsx_service.rb</code> — 1 warning</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **no comments that restate the code** — 83%
- ✅ contains file/memory write operations (38%) · bulk 14%, external 4%, multimodal 8%, language 3%, other 32%
- ✅ not focused on a Project (51%) · project 29%, badproject 16%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/runs_filter_service.rb</code> — 1 warning</summary>

*Is a @​project scoped, calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **logic is easy to follow** — 71%
- ✅ other (59%) · bulk 8%, external 3%, io 0%, multimodal 20%, language 10%
- ✅ focused on a single Project and has @​project instance (58%) · nonproject 31%, badproject 8%, other 3%

</details>

<details>
<summary>⚠️ <code>app/services/runs_merge_service.rb</code> — 2 warnings</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 74%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ⚠️ **logic is easy to follow** — 75%
- ✅ performs bulk operaitons on multiple models (51%) · external 3%, io 1%, multimodal 16%, language 1%, other 29%
- ✅ has models of the same project but does not use @​project (50%) · project 1%, nonproject 44%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/s3_service.rb</code> — 1 warning · 375 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 87% · lines 1–375
- ✅ all variables have meaningful names and follow rails conventions — 35–48%
- ✅ no comments that restate the code — 66–68%
- ✅ logic is easy to follow — 45–63%
- ✅ used to access external services (80%) · bulk 0%, io 0%, multimodal 0%, language 3%, other 17%
- ✅ not focused on a Project (77%) · project 13%, badproject 3%, other 7%

</details>

<details>
<summary>⚠️ <code>app/services/search_service.rb</code> — 2 warnings · 520 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 86% · lines 1–520
- ✅ all variables have meaningful names and follow rails conventions — 38–47%
- ✅ no comments that restate the code — 57–60%
- ⚠️ **logic is easy to follow** — 81% · lines 1–300
- ✅ other (38%) · bulk 16%, external 22%, io 0%, multimodal 17%, language 8%
- ✅ not focused on a Project (42%) · project 38%, badproject 17%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/stats_service.rb</code> — 2 warnings · 837 lines</summary>

- ⚠️ **is focused on a single purpose** — 86% · lines 1–837
- ✅ all variables have meaningful names and follow rails conventions — 28–32%
- ⚠️ **no comments that restate the code** — 88% · lines 1–837
- ✅ logic is easy to follow — 40–56%
- ✅ other (41%) · bulk 25%, external 1%, io 12%, multimodal 13%, language 7%
- ✅ not focused on a Project (61%) · project 4%, badproject 31%, other 5%

</details>

<details>
<summary>⚠️ <code>app/services/steps_service.rb</code> — 1 warning · 414 lines</summary>

*Is a @​project scoped, calls other services*

- ⚠️ **is focused on a single purpose** — 88% · lines 1–414
- ✅ all variables have meaningful names and follow rails conventions — 41–50%
- ✅ no comments that restate the code — 52%
- ✅ logic is easy to follow — 65–69%
- ✅ performs bulk operaitons on multiple models (41%) · external 1%, io 0%, multimodal 9%, language 32%, other 18%
- ✅ focused on a single Project and has @​project instance (55%) · nonproject 27%, badproject 14%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/stripe_service.rb</code> — 1 warning</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 87%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ used to access external services (91%) · bulk 2%, io 0%, multimodal 2%, language 0%, other 5%
- ✅ not focused on a Project (73%) · project 2%, badproject 16%, other 9%

</details>

<details>
<summary>⚠️ <code>app/services/stripe_subscription_sync_service.rb</code> — 2 warnings</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ⚠️ **all variables have meaningful names and follow rails conventions** — 83%
- ✅ no comments that restate the code
- ⚠️ **logic is easy to follow** — 77%
- ✅ used to access external services (53%) · bulk 0%, io 0%, multimodal 6%, language 1%, other 39%
- ✅ not focused on a Project (68%) · project 1%, badproject 24%, other 7%

</details>

<details>
<summary>⚠️ <code>app/services/subscription_service.rb</code> — 1 warning</summary>

*Calls other services, launches jobs*

- ⚠️ **is focused on a single purpose** — 81%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ other (31%) · bulk 28%, external 26%, io 0%, multimodal 15%, language 0%
- ✅ not focused on a Project (60%) · project 1%, badproject 32%, other 8%

</details>

<details>
<summary>⚠️ <code>app/services/suite_test_position_index_service.rb</code> — 2 warnings</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **no comments that restate the code** — 76%
- ⚠️ **logic is easy to follow** — 79%
- ✅ other (51%) · bulk 32%, external 0%, io 0%, multimodal 15%, language 2%
- ✅ focused on a single Project and has @​project instance (42%) · nonproject 37%, badproject 16%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/tags_service.rb</code> — 3 warnings</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 84%
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **no comments that restate the code** — 72%
- ⚠️ **logic is easy to follow** — 72%
- ✅ performs bulk operaitons on multiple models (28%) · external 2%, io 5%, multimodal 16%, language 25%, other 23%
- ✅ focused on a single Project and has @​project instance (43%) · nonproject 35%, badproject 18%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/test_run_statuses_recache_service.rb</code> — 1 warning</summary>

*Calls other services, launches jobs*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **logic is easy to follow** — 70%
- ✅ performs bulk operaitons on multiple models (40%) · external 11%, io 0%, multimodal 14%, language 3%, other 32%
- ✅ not focused on a Project (53%) · project 13%, badproject 27%, other 8%

</details>

<details>
<summary>⚠️ <code>app/services/testrun_extra_redis_service.rb</code> — 1 warning · 339 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 75% · lines 301–339
- ✅ all variables have meaningful names and follow rails conventions — 40–45%
- ✅ no comments that restate the code — 10–16%
- ✅ logic is easy to follow — 48–67%
- ✅ used to access external services (56%) · bulk 8%, io 1%, multimodal 7%, language 8%, other 20%
- ✅ not focused on a Project (79%) · project 1%, badproject 13%, other 7%

</details>

<details>
<summary>⚠️ <code>app/services/testruns_filter_service.rb</code> — 1 warning</summary>

- ⚠️ **is focused on a single purpose** — 75%
- ✅ all variables have meaningful names and follow rails conventions
- ✅ other (47%) · bulk 29%, external 1%, io 0%, multimodal 18%, language 5%
- ✅ focused on a single Project and has @​project instance (67%) · nonproject 10%, badproject 19%, other 4%

</details>

<details>
<summary>⚠️ <code>app/services/trial_service.rb</code> — 2 warnings</summary>

*Launches jobs*

- ⚠️ **is focused on a single purpose** — 80%
- ✅ all variables have meaningful names and follow rails conventions
- ⚠️ **logic is easy to follow** — 73%
- ✅ performs bulk operaitons on multiple models (52%) · external 1%, io 0%, multimodal 24%, language 0%, other 22%
- ✅ has models of the same project but does not use @​project (60%) · project 1%, nonproject 37%, other 2%

</details>

<details>
<summary>⚠️ <code>app/services/vector_indexer_service.rb</code> — 1 warning · 427 lines</summary>

*Calls other services*

- ⚠️ **is focused on a single purpose** — 78% · lines 301–427
- ✅ all variables have meaningful names and follow rails conventions — 41–45%
- ✅ no comments that restate the code — 13–63%
- ✅ logic is easy to follow — 45–51%
- ✅ used to access external services (54%) · bulk 11%, io 0%, multimodal 4%, language 1%, other 30%
- ✅ not focused on a Project (74%) · project 4%, badproject 13%, other 9%

</details>

<details>
<summary>✅ <code>app/services/action_service.rb</code> — 4 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ other (63%) · bulk 28%, external 2%, io 1%, multimodal 6%, language 0%
- ✅ not focused on a Project (86%) · project 1%, badproject 9%, other 4%

</details>

<details>
<summary>✅ <code>app/services/avatar_service.rb</code> — 5 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ used to access external services (67%) · bulk 0%, io 6%, multimodal 5%, language 1%, other 22%
- ✅ not focused on a Project (66%) · project 1%, badproject 26%, other 7%

</details>

<details>
<summary>✅ <code>app/services/azure_devops_send_report_service.rb</code> — 5 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ other (55%) · bulk 3%, external 28%, io 0%, multimodal 11%, language 3%
- ✅ not focused on a Project (65%) · project 3%, badproject 26%, other 7%

</details>

<details>
<summary>✅ <code>app/services/bulk_approvals_service.rb</code> — 5 rules</summary>

*Is a @​project scoped, calls other services, launches jobs*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ performs bulk operaitons on multiple models (85%) · external 2%, io 0%, multimodal 8%, language 0%, other 6%
- ✅ focused on a single Project and has @​project instance (71%) · nonproject 17%, badproject 10%, other 2%

</details>

<details>
<summary>✅ <code>app/services/bulk_milestones_service.rb</code> — 5 rules</summary>

*Calls other services, launches jobs*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ performs bulk operaitons on multiple models (79%) · external 0%, io 0%, multimodal 10%, language 2%, other 8%
- ✅ focused on a single Project and has @​project instance (51%) · nonproject 27%, badproject 19%, other 3%

</details>

<details>
<summary>✅ <code>app/services/bulk_testrun_extras_service.rb</code> — 5 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ performs bulk operaitons on multiple models (51%) · external 25%, io 2%, multimodal 2%, language 4%, other 15%
- ✅ not focused on a Project (83%) · project 1%, badproject 12%, other 4%

</details>

<details>
<summary>✅ <code>app/services/cleanup_partitions_service.rb</code> — 4 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ other (42%) · bulk 18%, external 33%, io 1%, multimodal 2%, language 4%
- ✅ not focused on a Project (67%) · project 3%, badproject 11%, other 19%

</details>

<details>
<summary>✅ <code>app/services/defect_sync_service.rb</code> — 5 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ used to access external services (82%) · bulk 0%, io 0%, multimodal 3%, language 0%, other 14%
- ✅ not focused on a Project (65%) · project 1%, badproject 28%, other 6%

</details>

<details>
<summary>✅ <code>app/services/demo_service.rb</code> — 4 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ performs bulk operaitons on multiple models (63%) · external 6%, io 2%, multimodal 22%, language 0%, other 7%
- ✅ focused on a single Project and has @​project instance (98%) · nonproject 0%, badproject 1%, other 0%

</details>

<details>
<summary>✅ <code>app/services/export_feature_files_service.rb</code> — 4 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ contains file/memory write operations (65%) · bulk 10%, external 1%, multimodal 2%, language 1%, other 21%
- ✅ not focused on a Project (51%) · project 25%, badproject 17%, other 7%

</details>

<details>
<summary>✅ <code>app/services/grep_service.rb</code> — 5 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ logic is easy to follow
- ✅ performs bulk operaitons on multiple models (38%) · external 4%, io 0%, multimodal 28%, language 5%, other 24%
- ✅ focused on a single Project and has @​project instance (49%) · nonproject 16%, badproject 32%, other 3%

</details>

<details>
<summary>✅ <code>app/services/http_response_formatter_service.rb</code> — 6 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ logic is easy to follow
- ✅ parsing of a language or a format (57%) · bulk 0%, external 9%, io 0%, multimodal 1%, other 34%
- ✅ not focused on a Project (87%) · project 0%, badproject 4%, other 8%

</details>

<details>
<summary>✅ <code>app/services/loggable_reports_storage_service.rb</code> — 4 rules</summary>

*Calls other services, launches jobs*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ other (56%) · bulk 1%, external 36%, io 1%, multimodal 1%, language 4%
- ✅ not focused on a Project (55%) · project 40%, badproject 2%, other 3%

</details>

<details>
<summary>✅ <code>app/services/maintenance_message_service.rb</code> — 4 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ other (34%) · bulk 18%, external 23%, io 23%, multimodal 2%, language 0%
- ✅ not focused on a Project (79%) · project 1%, badproject 17%, other 3%

</details>

<details>
<summary>✅ <code>app/services/markdown_lint_service.rb</code> — 4 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ parsing of a language or a format (54%) · bulk 4%, external 1%, io 7%, multimodal 0%, other 33%
- ✅ not focused on a Project (76%) · project 3%, badproject 8%, other 13%

</details>

<details>
<summary>✅ <code>app/services/ms_teams_service.rb</code> — 5 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ used to access external services (56%) · bulk 1%, io 0%, multimodal 1%, language 14%, other 28%
- ✅ not focused on a Project (82%) · project 2%, badproject 8%, other 7%

</details>

<details>
<summary>✅ <code>app/services/pdf_testrun_details_service.rb</code> — 6 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ logic is easy to follow
- ✅ other (50%) · bulk 8%, external 5%, io 0%, multimodal 7%, language 30%
- ✅ not focused on a Project (71%) · project 6%, badproject 17%, other 6%

</details>

<details>
<summary>✅ <code>app/services/rules_base_service.rb</code> — 4 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ parsing of a language or a format (96%) · bulk 0%, external 1%, io 0%, multimodal 0%, other 3%
- ✅ not focused on a Project (86%) · project 0%, badproject 5%, other 8%

</details>

<details>
<summary>✅ <code>app/services/run_termination_service.rb</code> — 4 rules</summary>

*Is a @​project scoped*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ performs bulk operaitons on multiple models (74%) · external 1%, io 0%, multimodal 12%, language 0%, other 14%
- ✅ focused on a single Project and has @​project instance (56%) · nonproject 11%, badproject 30%, other 3%

</details>

<details>
<summary>✅ <code>app/services/slack_service.rb</code> — 5 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ used to access external services (64%) · bulk 1%, io 0%, multimodal 2%, language 5%, other 28%
- ✅ not focused on a Project (67%) · project 2%, badproject 24%, other 7%

</details>

<details>
<summary>✅ <code>app/services/stack_meilisearch_service.rb</code> — 5 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ used to access external services (73%) · bulk 13%, io 1%, multimodal 4%, language 0%, other 10%
- ✅ not focused on a Project (75%) · project 1%, badproject 16%, other 9%

</details>

<details>
<summary>✅ <code>app/services/stripe_meter_service.rb</code> — 6 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ logic is easy to follow
- ✅ used to access external services (87%) · bulk 7%, io 0%, multimodal 2%, language 0%, other 4%
- ✅ not focused on a Project (74%) · project 2%, badproject 17%, other 8%

</details>

<details>
<summary>✅ <code>app/services/telegram_service.rb</code> — 5 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ used to access external services (57%) · bulk 1%, io 0%, multimodal 3%, language 13%, other 27%
- ✅ not focused on a Project (75%) · project 1%, badproject 16%, other 8%

</details>

<details>
<summary>✅ <code>app/services/transcription_service.rb</code> — 6 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ logic is easy to follow
- ✅ used to access external services (62%) · bulk 0%, io 1%, multimodal 1%, language 16%, other 19%
- ✅ not focused on a Project (77%) · project 11%, badproject 6%, other 7%

</details>

<details>
<summary>✅ <code>app/services/usage_stats_service.rb</code> — 6 rules</summary>

*Calls other services*

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ no comments that restate the code
- ✅ logic is easy to follow
- ✅ other (36%) · bulk 23%, external 30%, io 0%, multimodal 8%, language 3%
- ✅ not focused on a Project (55%) · project 4%, badproject 35%, other 6%

</details>

<details>
<summary>✅ <code>app/services/webhook_notification_service.rb</code> — 4 rules</summary>

- ✅ is focused on a single purpose
- ✅ all variables have meaningful names and follow rails conventions
- ✅ used to access external services (87%) · bulk 0%, io 0%, multimodal 3%, language 1%, other 10%
- ✅ not focused on a Project (79%) · project 2%, badproject 13%, other 6%

</details>

<sub>0 calls · 0 tokens · 0.4s</sub>
