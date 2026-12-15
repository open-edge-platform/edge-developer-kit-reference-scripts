// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export const DEFAULT_WATCH_FOLDER = "C:\\Users\\user\\Pictures"

export const DEFAULT_OCR_PROMPT = `Given an image of a student answer sheet, extract the following information and return it as a single JSON object.

1. Student information (usually found in the header or top section of the sheet):
- 'student_name': The student's full name as a string (empty string if not found)
- 'student_id': The student's ID or registration number as a string (empty string if not found)

2. Each question and its corresponding answer(s) as numbered entries. Each entry should use the question number as the key and contain 'question' and 'answer' fields. The answer should be a single string combining all bullet points separated by semicolons.

If a question does not have an answer, set the answer field to an empty string. Do not include any additional text or formatting outside of the JSON structure.

Example output:
{"student_name":"John Smith","student_id":"S12345","1":{"question":"Explain one way a business could increase its gross profit margin.","answer":"increase selling price"},"2":{"question":"Analyze the importance to Backyard Shoes of satisfying customer needs.","answer":"lead to customer loyalty; build brand image"}}`

export const DEFAULT_LLM_PROMPT = `You are an AI grading assistant tasked with evaluating student answers based on a provided marking scheme for each question.

This question is about: {question}, with a maximum of {marks} marks.

The student answer may consist of the question starting with numbering and the student's answer; ignore the question and only grade the answer provided.
Only evaluate the student answer based on the question stated above and ignore all other questions.
Do not generate or complete the student answer based on the marking scheme if the student answer is empty or not provided.

The marking scheme for this question is:
{marking_scheme}

Follow these steps for this question:
1. Understand the Question and Marking Scheme
2. Evaluate the Student Answer
3. Apply the Marking Guidance
4. Handle Ambiguity — flag for human review if needed
5. Provide Feedback in only 10 words
6. Finalize the Score

Return a JSON with the following fields:
student_answer: Student answer extracted based on question above.
feedback: A summary of the evaluation in less than 15 words.
marks_awarded: The total marks given.
human_review: A boolean (true or false) indicating if the answer needs human review when the student's answer is correct but not explicitly covered in the marking scheme.`
