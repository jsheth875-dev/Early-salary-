#!/usr/bin/env python3
"""
Test script for new Employer and Admin APIs
Testing specific endpoints as requested in review
"""

import requests
import json
import sys
from datetime import datetime

# Backend URL from review request
BASE_URL = "https://salary-advance-app-4.preview.emergentagent.com/api"

def test_endpoint(endpoint, method="GET", data=None, params=None):
    """Test an API endpoint and return response"""
    url = f"{BASE_URL}{endpoint}"
    
    print(f"\n{'='*60}")
    print(f"Testing: {method} {url}")
    if params:
        print(f"Params: {params}")
    if data:
        print(f"Data: {json.dumps(data, indent=2)}")
    print(f"{'='*60}")
    
    try:
        if method == "GET":
            response = requests.get(url, params=params, timeout=30)
        elif method == "POST":
            response = requests.post(url, json=data, params=params, timeout=30)
        else:
            print(f"❌ Unsupported method: {method}")
            return None
        
        print(f"Status Code: {response.status_code}")
        print(f"Response Headers: {dict(response.headers)}")
        
        try:
            response_json = response.json()
            print(f"Response Body: {json.dumps(response_json, indent=2)}")
            
            # Check if response indicates success
            if response.status_code == 200:
                if isinstance(response_json, dict) and response_json.get('success') is True:
                    print(f"✅ SUCCESS: Endpoint working correctly")
                    return response_json
                elif isinstance(response_json, dict) and 'success' in response_json:
                    print(f"❌ FAILED: success={response_json.get('success')}")
                    return response_json
                else:
                    print(f"✅ SUCCESS: Valid response received (no success field)")
                    return response_json
            else:
                print(f"❌ FAILED: HTTP {response.status_code}")
                return response_json
                
        except ValueError:
            print(f"Response Text: {response.text[:500]}")
            print(f"❌ FAILED: Invalid JSON response")
            return None
            
    except requests.exceptions.Timeout:
        print(f"❌ FAILED: Request timeout after 30 seconds")
        return None
    except requests.exceptions.ConnectionError:
        print(f"❌ FAILED: Connection error")
        return None
    except Exception as e:
        print(f"❌ FAILED: {str(e)}")
        return None

def main():
    print("🚀 Starting Admin & Employer API Testing")
    print(f"Backend URL: {BASE_URL}")
    print(f"Test Time: {datetime.now().isoformat()}")
    
    test_results = []
    
    # Test 1: POST /api/admin/init-demo-jobs - Initialize demo jobs
    print(f"\n\n📋 TEST 1: Initialize Demo Jobs")
    result = test_endpoint("/admin/init-demo-jobs", method="POST")
    test_results.append({
        "test": "POST /api/admin/init-demo-jobs",
        "expected": "success=true",
        "status": "✅ PASSED" if result and result.get('success') is True else "❌ FAILED",
        "response": result
    })
    
    # Test 2: GET /api/jobs - Get all jobs
    print(f"\n\n📋 TEST 2: Get All Jobs")
    result = test_endpoint("/jobs", method="GET")
    has_jobs = result and result.get('success') is True and 'jobs' in result
    test_results.append({
        "test": "GET /api/jobs",
        "expected": "list of jobs",
        "status": "✅ PASSED" if has_jobs else "❌ FAILED",
        "response": result,
        "jobs_count": len(result.get('jobs', [])) if result else 0
    })
    
    # Test 3: GET /api/admin/analytics - Get admin analytics
    print(f"\n\n📋 TEST 3: Get Admin Analytics")
    result = test_endpoint("/admin/analytics", method="GET")
    has_analytics = (result and result.get('success') is True and 
                    'analytics' in result and 
                    'users' in result.get('analytics', {}) and
                    'jobs' in result.get('analytics', {}) and
                    'applications' in result.get('analytics', {}))
    test_results.append({
        "test": "GET /api/admin/analytics",
        "expected": "analytics object with users, jobs, applications counts",
        "status": "✅ PASSED" if has_analytics else "❌ FAILED",
        "response": result
    })
    
    # Test 4: GET /api/admin/users - Get all users
    print(f"\n\n📋 TEST 4: Get All Users")
    result = test_endpoint("/admin/users", method="GET")
    has_users = result and result.get('success') is True and 'users' in result
    test_results.append({
        "test": "GET /api/admin/users",
        "expected": "list of users with roles",
        "status": "✅ PASSED" if has_users else "❌ FAILED",
        "response": result,
        "users_count": len(result.get('users', [])) if result else 0
    })
    
    # Test 5: POST /api/jobs?employer_id=test123 - Create a job
    print(f"\n\n📋 TEST 5: Create New Job")
    job_data = {
        "title": "Test Developer",
        "company": "Test Corp",
        "location": "Mumbai",
        "salary_range": "10-15 LPA",
        "job_type": "full-time",
        "description": "Test job",
        "requirements": ["React", "Node"]
    }
    params = {"employer_id": "test123"}
    result = test_endpoint("/jobs", method="POST", data=job_data, params=params)
    job_created = result and result.get('success') is True and 'job' in result
    test_results.append({
        "test": "POST /api/jobs?employer_id=test123",
        "expected": "success=true, job object",
        "status": "✅ PASSED" if job_created else "❌ FAILED",
        "response": result
    })
    
    # Print Summary
    print(f"\n\n{'='*80}")
    print(f"🏁 TEST SUMMARY")
    print(f"{'='*80}")
    
    passed_count = 0
    for i, test in enumerate(test_results, 1):
        print(f"{i}. {test['test']}")
        print(f"   Expected: {test['expected']}")
        print(f"   Result: {test['status']}")
        if 'jobs_count' in test:
            print(f"   Jobs Found: {test['jobs_count']}")
        if 'users_count' in test:
            print(f"   Users Found: {test['users_count']}")
        if test['status'].startswith('✅'):
            passed_count += 1
        print()
    
    print(f"Overall Result: {passed_count}/{len(test_results)} tests passed")
    
    if passed_count == len(test_results):
        print("🎉 ALL TESTS PASSED! Admin & Employer APIs are working correctly.")
        return 0
    else:
        print(f"⚠️  {len(test_results) - passed_count} tests failed. Please check the API implementation.")
        return 1

if __name__ == "__main__":
    exit_code = main()
    sys.exit(exit_code)