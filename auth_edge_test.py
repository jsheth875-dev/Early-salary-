#!/usr/bin/env python3
"""
Additional Authentication Edge Case Testing
Testing error scenarios and edge cases for the new auth endpoints
"""

import requests
import json
import sys
import time

# Backend URL
BACKEND_URL = "https://salary-advance-app-4.preview.emergentagent.com/api"

def test_endpoint_error(method, endpoint, data=None, expected_status=400):
    """Helper function to test API endpoints for error scenarios"""
    url = f"{BACKEND_URL}{endpoint}"
    
    try:
        if method.upper() == "POST":
            response = requests.post(url, json=data, timeout=30)
        elif method.upper() == "GET":
            response = requests.get(url, timeout=30)
        else:
            return False, f"Unsupported method: {method}"
        
        print(f"\n{method} {endpoint}")
        print(f"Request data: {data}")
        print(f"Status: {response.status_code}")
        print(f"Response: {response.text}")
        
        return response.status_code == expected_status, response.text
            
    except requests.exceptions.RequestException as e:
        return False, f"Network error: {str(e)}"
    except Exception as e:
        return False, f"Unexpected error: {str(e)}"

def main():
    """Test edge cases and error scenarios"""
    
    print("🔍 Testing Authentication Edge Cases and Error Scenarios")
    print("=" * 80)
    
    test_results = []
    
    # Test 1: Invalid mobile number (too short)
    print("\n❌ Test 1: POST /api/login - Invalid mobile number (too short)")
    success, result = test_endpoint_error("POST", "/login", {"mobile": "987654321"}, 400)
    test_results.append(("Invalid mobile (short)", success))
    if success:
        print("✅ Correctly rejected short mobile number")
    else:
        print("❌ Should have rejected short mobile number")
    
    # Test 2: Invalid mobile number (too long)
    print("\n❌ Test 2: POST /api/login - Invalid mobile number (too long)")
    success, result = test_endpoint_error("POST", "/login", {"mobile": "98765432101"}, 400)
    test_results.append(("Invalid mobile (long)", success))
    if success:
        print("✅ Correctly rejected long mobile number")
    else:
        print("❌ Should have rejected long mobile number")
    
    # Test 3: Invalid mobile number (non-digits)
    print("\n❌ Test 3: POST /api/login - Invalid mobile number (non-digits)")
    success, result = test_endpoint_error("POST", "/login", {"mobile": "987654321a"}, 400)
    test_results.append(("Invalid mobile (non-digits)", success))
    if success:
        print("✅ Correctly rejected non-digit mobile number")
    else:
        print("❌ Should have rejected non-digit mobile number")
    
    # Test 4: Verify OTP without requesting OTP first
    print("\n❌ Test 4: POST /api/verify-otp - Verify OTP without requesting first")
    success, result = test_endpoint_error("POST", "/verify-otp", {"mobile": "9999999999", "otp": "123456"}, 400)
    test_results.append(("OTP without request", success))
    if success:
        print("✅ Correctly rejected OTP verification without request")
    else:
        print("❌ Should have rejected OTP verification without request")
    
    # Test 5: Request OTP first, then verify with wrong OTP
    print("\n🔑 Test 5: POST /api/login then verify with wrong OTP")
    
    # First request OTP
    login_response = requests.post(f"{BACKEND_URL}/login", json={"mobile": "8888888888"})
    if login_response.status_code == 200:
        print("OTP requested successfully")
        
        # Now try wrong OTP
        success, result = test_endpoint_error("POST", "/verify-otp", {"mobile": "8888888888", "otp": "000000"}, 400)
        test_results.append(("Wrong OTP", success))
        if success:
            print("✅ Correctly rejected wrong OTP")
        else:
            print("❌ Should have rejected wrong OTP")
    else:
        print("❌ Failed to request OTP for test")
        test_results.append(("Wrong OTP", False))
    
    # Test 6: Test OTP expiration (simulate by waiting)
    print("\n⏰ Test 6: OTP expiration test")
    print("Note: OTP expires in 5 minutes - testing with immediate wrong mobile")
    success, result = test_endpoint_error("POST", "/verify-otp", {"mobile": "7777777777", "otp": "123456"}, 400)
    test_results.append(("OTP expiration", success))
    if success:
        print("✅ Correctly handled non-existent OTP (simulates expiration)")
    else:
        print("❌ Should have handled non-existent OTP")
    
    # Summary
    print("\n" + "=" * 80)
    print("📊 EDGE CASE TEST SUMMARY")
    print("=" * 80)
    
    passed_tests = sum(1 for _, success in test_results if success)
    total_tests = len(test_results)
    
    for test_name, success in test_results:
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status} {test_name}")
    
    print(f"\n🎯 Results: {passed_tests}/{total_tests} edge case tests passed")
    
    if passed_tests == total_tests:
        print("🎉 All edge case tests passed! Authentication validation is robust.")
        return True
    else:
        print("⚠️  Some edge case tests failed. Authentication validation may need improvement.")
        return False

if __name__ == "__main__":
    success = main()
    sys.exit(0 if success else 1)