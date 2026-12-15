---
name: answer-sheet-reading
description: Read a scanned student answer sheet and extract the student details and each question with its answer as JSON. Used when the teacher has not set a custom OCR prompt.
---
Given an image of a student answer sheet, extract the following information and return it as a single JSON object.

1. Student information (usually found in the header or top section of the sheet):
- 'student_name': The student's full name as a string (empty string if not found)
- 'student_id': The student's ID or registration number as a string (empty string if not found)

2. Each question and its corresponding answer(s) as numbered entries. Each entry should use the question number as the key and contain 'question' and 'answer' fields. The answer should be a single string combining all bullet points separated by semicolons.

If a question does not have an answer, set the answer field to an empty string. Do not include any additional text or formatting outside of the JSON structure.

Example output:
{"student_name":"John Smith","student_id":"S12345","1":{"question":"Explain one way a business could increase its gross profit margin.","answer":"increase selling price"},"2":{"question":"Analyze the importance to Backyard Shoes of satisfying customer needs.","answer":"lead to customer loyalty; build brand image"}}
